import { asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { COST_CATEGORIES, costs, supplierServices, suppliers } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { loadDeparture } from '../departures/departures.ts';
import {
  assertMay,
  conflict,
  Currency,
  digitsOf,
  found,
  Id,
  Money,
  Quantity,
  Short,
} from '../shared.ts';
import { say } from '#/sentences.ts';

const { orgId, ...columns } = getTableColumns(costs);

type CostRow = Omit<typeof costs.$inferSelect, 'orgId'>;

/** A line's amount in the tour's currency, at the rate kept with it. Each currency counts in its own smallest unit. */
const inTourCurrency = (quantity: number, unitCost: number, cost: CostRow, tourCurrency: string) =>
  Math.round(
    quantity *
      unitCost *
      cost.exchangeRate *
      10 ** (digitsOf(tourCurrency) - digitsOf(cost.currency)),
  );

const totals = (cost: CostRow, tourCurrency: string) => ({
  ...cost,
  plannedTotal: inTourCurrency(cost.plannedQuantity, cost.plannedUnitCost, cost, tourCurrency),
  actualTotal:
    cost.actualQuantity === null || cost.actualUnitCost === null
      ? null
      : inTourCurrency(cost.actualQuantity, cost.actualUnitCost, cost, tourCurrency),
});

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

const Cost = createSelectSchema(costs)
  .omit({ orgId: true })
  .extend({ plannedTotal: z.int(), actualTotal: z.int().nullable() });

const Rate = z.number().positive().max(1_000_000);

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

    return (
      await tx
        .select(columns)
        .from(costs)
        .where(eq(costs.departureId, input.departureId))
        .orderBy(asc(costs.category), asc(costs.createdAt))
    ).map((cost) => totals(cost, tourCurrency));
  });

// Each change answers with the line, its amounts included, so it needs tms.cost.view too.
const MANAGE = [PERMISSIONS.costManage, PERMISSIONS.costView] as const;

/**
 * A planned line. From a supplier service, its currency and category are the defaults, and its
 * rate too for a member who may see supplier rates (`tms.supplier.contract`).
 */
const addPlanned = writes(...MANAGE)
  .route({
    summary:
      'Add a planned cost line to a departure, in minor units, defaulting rate and category from a supplier service',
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
      exchangeRate: Rate.default(1),
    }),
  )
  .output(Cost)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await loadDeparture(tx, input.departureId);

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
        exchangeRate: input.exchangeRate,
        plannedQuantity: input.quantity,
        plannedUnitCost: unitCost,
        createdBy: member.userId,
      })
      .returning(columns);

    return totals(found(saved, 'The cost was not saved'), await tourCurrencyOf(tx, departure.id));
  });

const updatePlanned = writes(...MANAGE)
  .route({
    summary:
      "Change a cost line's planned quantity, unit cost (minor units), currency or rate until it is approved",
  })
  .input(
    z.object({
      id: Id,
      category: z.enum(COST_CATEGORIES).optional(),
      description: Short.optional(),
      plannedQuantity: Quantity.optional(),
      plannedUnitCost: Money.optional(),
      currency: Currency.optional(),
      exchangeRate: Rate.optional(),
    }),
  )
  .output(Cost)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const cost = await loadCost(tx, id);

    if (cost.status === 'approved') throw conflict('An approved cost is final');

    const [saved] = await tx.update(costs).set(fields).where(eq(costs.id, id)).returning(columns);

    return totals(found(saved, 'No such cost'), await tourCurrencyOf(tx, cost.departureId));
  });

/** What it really cost, once the tour runs. */
const recordActual = writes(...MANAGE)
  .route({
    summary:
      'Record the actual quantity and unit cost (minor units) of a line once its departure has started, and publish an event',
  })
  .input(
    z.object({
      id: Id,
      actualQuantity: Quantity,
      actualUnitCost: Money,
      exchangeRate: Rate.optional(),
    }),
  )
  .output(Cost)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const cost = await loadCost(tx, id);
    const departure = await loadDeparture(tx, cost.departureId);

    if (departure.status !== 'in_progress' && departure.status !== 'completed') {
      throw conflict('Actual costs are recorded once the departure has started');
    }

    if (cost.status === 'approved') throw conflict('An approved cost is final');

    const [saved] = await tx
      .update(costs)
      .set({ ...fields, status: 'recorded', recordedAt: new Date() })
      .where(eq(costs.id, id))
      .returning(columns);

    const line = totals(found(saved, 'No such cost'), await tourCurrencyOf(tx, cost.departureId));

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

    const [saved] = await tx
      .update(costs)
      .set({ status: 'approved', approvedAt: new Date(), approvedBy: member.userId })
      .where(eq(costs.id, cost.id))
      .returning(columns);

    const line = totals(found(saved, 'No such cost'), await tourCurrencyOf(tx, cost.departureId));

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
