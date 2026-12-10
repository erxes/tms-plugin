import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { COST_CATEGORIES, costs, supplierServices, suppliers } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { loadDeparture } from '../departures/departures.ts';
import {
  assertMay,
  conflict,
  Currency,
  found,
  Id,
  Money,
  Quantity,
  refuse,
  Short,
} from '../shared.ts';
import { say } from '#/sentences.ts';
import { RateFields, rateFor } from './rates.ts';
import { costValuation } from './valuation.ts';

const { orgId, ...columns } = getTableColumns(costs);

const pricedColumns = (currency: string) => {
  const tourCurrency = sql<string>`${currency}::text`;
  const { planned, actual, review } = costValuation(tourCurrency);

  return {
    ...columns,
    tourCurrency,
    plannedTotal: planned.mapWith(Number),
    actualTotal: actual.mapWith((value) => (value === null ? null : Number(value))),
    costVariance: sql<number | null>`${actual} - ${planned}`.mapWith(Number),
    fxReviewRequired: review,
  };
};

const tourCurrencyOf = async (tx: Tx, departureId: string) =>
  found(
    (
      await tx
        .select({ currency: tours.currency })
        .from(departures)
        .innerJoin(tours, eq(tours.id, departures.tourId))
        .where(eq(departures.id, departureId))
    )[0],
    'No such departure',
  ).currency;

const Cost = createSelectSchema(costs).omit({ orgId: true }).extend({
  tourCurrency: Currency,
  plannedTotal: z.int(),
  actualTotal: z.int().nullable(),
  costVariance: z.int().nullable(),
  fxReviewRequired: z.boolean(),
});

/** Verify the total fits the integer contract while the write can still roll back. */
const savedCost = (row: unknown) => {
  const result = Cost.safeParse(row);

  if (!result.success)
    throw refuse('BAD_REQUEST', 'The converted cost exceeds the supported amount.');

  return result.data;
};

/** The line, locked: each change checks its status under the lock, so approval stays final. */
const loadCost = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(costs).where(eq(costs.id, id)).for('update'))[0],
    'No such cost',
  );

const list = reads(PERMISSIONS.costView)
  .route({
    summary:
      "List a departure's cost lines by category, with planned and actual totals in the tour currency's minor units",
  })
  .input(z.object({ departureId: Id }))
  .output(z.array(Cost))
  .handler(async ({ input, context: { tx } }) => {
    const tourCurrency = await tourCurrencyOf(tx, input.departureId);

    return tx
      .select(pricedColumns(tourCurrency))
      .from(costs)
      .where(eq(costs.departureId, input.departureId))
      .orderBy(asc(costs.category), asc(costs.createdAt));
  });

// Each change answers with the line, its amounts included, so it needs tms.cost.view too.
const MANAGE = [PERMISSIONS.costManage, PERMISSIONS.costView] as const;

/**
 * A planned line. From a supplier service, its currency and category are the defaults, and its
 * unit cost too for a member who may see supplier prices (`tms.supplier.contract`).
 */
const addPlanned = writes(...MANAGE)
  .route({
    summary:
      'Add a planned cost in minor units. A supplier service can supply its unit cost and currency. Foreign costs require an explicit exchange rate.',
  })
  .input(
    z.object({
      departureId: Id,
      serviceId: Id.nullable().default(null),
      supplierId: Id.nullable().default(null),
      resourceId: Id.nullable().default(null),
      category: z.enum(COST_CATEGORIES).optional(),
      description: Short.default(''),
      quantity: Quantity,
      unitCost: Money.optional(),
      currency: Currency.optional(),
      ...RateFields,
    }),
  )
  .output(Cost)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.departureId);

    if (departure.status === 'cancelled') throw conflict('The departure is cancelled');

    const service = input.serviceId
      ? found(
          (
            await tx.select().from(supplierServices).where(eq(supplierServices.id, input.serviceId))
          )[0],
          'No such service',
        )
      : null;

    const supplierId = service?.supplierId ?? input.supplierId;

    if (supplierId) {
      const [supplier] = await tx
        .select({ status: suppliers.status })
        .from(suppliers)
        .where(eq(suppliers.id, supplierId));

      if (supplier?.status !== 'approved')
        throw conflict('Only an approved supplier can be costed');
    }

    assertMay(
      member,
      PERMISSIONS.supplierContract,
      input.unitCost === undefined && service !== null,
      "a line at the service's rate",
    );

    const unitCost = input.unitCost ?? service?.unitCost;
    const currency = input.currency ?? service?.currency;

    if (unitCost === undefined || !currency)
      throw conflict('Give a unit cost and currency, or pick a service');

    if (input.unitCost === undefined && service && currency !== service.currency)
      throw refuse('BAD_REQUEST', 'Enter the unit cost when changing its currency.');

    const tourCurrency = await tourCurrencyOf(tx, departure.id);
    const exchangeRate = rateFor(input, currency, tourCurrency);

    const [saved] = await tx
      .insert(costs)
      .values({
        orgId: member.orgId,
        departureId: departure.id,
        serviceId: service?.id ?? null,
        supplierId,
        resourceId: input.resourceId,
        category: input.category ?? service?.category ?? 'other',
        description: input.description || service?.name || '',
        currency,
        exchangeRate,
        plannedRateVerified: true,
        plannedQuantity: input.quantity,
        plannedUnitCost: unitCost,
        createdBy: member.userId,
      })
      .returning(pricedColumns(tourCurrency));

    return savedCost(found(saved, 'The cost was not saved'));
  });

const updatePlanned = writes(...MANAGE)
  .route({
    summary:
      'Change the plan before recording an actual amount. Changing the cost currency requires an amount in the new currency and its rate.',
  })
  .input(
    z.object({
      id: Id,
      category: z.enum(COST_CATEGORIES).optional(),
      description: Short.optional(),
      plannedQuantity: Quantity.optional(),
      plannedUnitCost: Money.optional(),
      currency: Currency.optional(),
      ...RateFields,
    }),
  )
  .output(Cost)
  .handler(
    async ({
      input: { id, exchangeRate, rateFromCurrency, rateToCurrency, ...fields },
      context: { tx },
    }) => {
      const cost = await loadCost(tx, id);

      if (cost.status === 'approved') throw conflict('An approved cost is final');

      if (cost.status !== 'planned')
        throw conflict('The plan is fixed once an actual cost is recorded.');

      const tourCurrency = await tourCurrencyOf(tx, cost.departureId);
      const currency = fields.currency ?? cost.currency;

      if (currency !== cost.currency && fields.plannedUnitCost === undefined)
        throw refuse('BAD_REQUEST', 'Enter the unit cost when changing its currency.');

      const previous =
        currency === cost.currency && currency !== tourCurrency && cost.plannedRateVerified
          ? cost.exchangeRate
          : undefined;

      const rate = rateFor(
        { exchangeRate: exchangeRate ?? previous, rateFromCurrency, rateToCurrency },
        currency,
        tourCurrency,
      );

      const [saved] = await tx
        .update(costs)
        .set({ ...fields, exchangeRate: rate, plannedRateVerified: true })
        .where(eq(costs.id, id))
        .returning(pricedColumns(tourCurrency));

      return savedCost(found(saved, 'No such cost'));
    },
  );

/** What it really cost, once the tour runs. */
const recordActual = writes(...MANAGE)
  .route({
    summary:
      'Record actual quantity, unit cost and its own exchange rate once the departure has started',
  })
  .input(
    z.object({
      id: Id,
      actualQuantity: Quantity,
      actualUnitCost: Money,
      ...RateFields,
    }),
  )
  .output(Cost)
  .handler(async ({ input, context: { tx, member } }) => {
    const { id, actualQuantity, actualUnitCost } = input;
    const cost = await loadCost(tx, id);
    const departure = await loadDeparture(tx, cost.departureId);

    if (departure.status !== 'in_progress' && departure.status !== 'completed') {
      throw conflict('Actual costs are recorded once the departure has started');
    }

    if (cost.status === 'approved') throw conflict('An approved cost is final');

    const tourCurrency = await tourCurrencyOf(tx, cost.departureId);
    const actualExchangeRate = rateFor(input, cost.currency, tourCurrency);

    const [saved] = await tx
      .update(costs)
      .set({
        actualQuantity,
        actualUnitCost,
        actualExchangeRate,
        status: 'recorded',
        recordedAt: new Date(),
      })
      .where(eq(costs.id, id))
      .returning(pricedColumns(tourCurrency));

    const line = savedCost(found(saved, 'No such cost'));

    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.cost.actual_recorded',
      entityType: 'departure',
      entityId: cost.departureId,
      payload: {
        costId: id,
        departureId: cost.departureId,
        category: line.category,
      },
      summary: say('costRecorded', { cost: line.description || line.category }),
      actorUserId: member.userId,
    });

    return line;
  });

const approve = writes(PERMISSIONS.costApprove, PERMISSIONS.costView)
  .route({ summary: 'Approve a recorded cost line, making it final, and write audit' })
  .input(z.object({ id: Id }))
  .output(Cost)
  .handler(async ({ input, context: { tx, member } }) => {
    const cost = await loadCost(tx, input.id);

    if (cost.status !== 'recorded') throw conflict('Record the actual cost before approving it');

    const tourCurrency = await tourCurrencyOf(tx, cost.departureId);

    if (
      cost.actualExchangeRate === null &&
      (cost.currency !== tourCurrency || cost.exchangeRate !== 1)
    )
      throw conflict('Record the actual cost with its exchange rate before approving.');

    const [saved] = await tx
      .update(costs)
      .set({ status: 'approved', approvedAt: new Date(), approvedBy: member.userId })
      .where(eq(costs.id, cost.id))
      .returning(pricedColumns(tourCurrency));

    const line = savedCost(found(saved, 'No such cost'));

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.cost.approved',
      targetType: 'cost',
      targetId: cost.id,
      targetLabel: cost.description,
      changes: { planned: line.plannedTotal, actual: line.actualTotal },
    });

    return line;
  });

const remove = writes(...MANAGE)
  .route({ summary: 'Delete a cost line that has no actual cost recorded yet' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const cost = await loadCost(tx, input.id);

    if (cost.status !== 'planned')
      throw conflict('Only a cost with no actual recorded can be deleted');

    await tx.delete(costs).where(eq(costs.id, cost.id));

    return { id: cost.id };
  });

export const costProcedures = { list, addPlanned, updatePlanned, recordActual, approve, remove };
