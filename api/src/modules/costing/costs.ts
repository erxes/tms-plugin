import { asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { COST_CATEGORIES, costs, supplierServices, suppliers } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { loadDeparture } from '../departures/departures.ts';
import { conflict, Currency, found, Id, Money, Quantity, Short } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(costs);

type CostRow = Omit<typeof costs.$inferSelect, 'orgId'>;

/** A line's amount in the tour's currency, at the rate kept with it. */
export const inTourCurrency = (quantity: number, unitCost: number, rate: number) =>
  Math.round(quantity * unitCost * rate);

const totals = (cost: CostRow) => ({
  ...cost,
  plannedTotal: inTourCurrency(cost.plannedQuantity, cost.plannedUnitCost, cost.exchangeRate),
  actualTotal:
    cost.actualQuantity === null || cost.actualUnitCost === null
      ? null
      : inTourCurrency(cost.actualQuantity, cost.actualUnitCost, cost.exchangeRate),
});

const Cost = createSelectSchema(costs)
  .omit({ orgId: true })
  .extend({ plannedTotal: z.int(), actualTotal: z.int().nullable() });

const Rate = z.number().positive().max(1_000_000);

const loadCost = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(costs).where(eq(costs.id, id)))[0], 'No such cost');

const list = reads(PERMISSIONS.costView)
  .input(z.object({ departureId: Id }))
  .output(z.array(Cost))
  .handler(async ({ input, context: { tx } }) =>
    (
      await tx
        .select(columns)
        .from(costs)
        .where(eq(costs.departureId, input.departureId))
        .orderBy(asc(costs.category), asc(costs.createdAt))
    ).map(totals),
  );

/** A planned line. From a supplier service, its rate, currency and category are the defaults. */
const addPlanned = writes(PERMISSIONS.costManage)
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

    return totals(found(saved, 'The cost was not saved'));
  });

const updatePlanned = writes(PERMISSIONS.costManage)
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

    return totals(found(saved, 'No such cost'));
  });

/** What it really cost, once the tour runs. */
const recordActual = writes(PERMISSIONS.costManage)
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

    const line = totals(found(saved, 'No such cost'));

    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.cost.actual_recorded',
      entityType: 'departure',
      entityId: cost.departureId,
      payload: {
        costId: id,
        departureId: cost.departureId,
        category: line.category,
        planned: line.plannedTotal,
        actual: line.actualTotal,
      },
      actorUserId: member.userId,
    });

    return line;
  });

const approve = writes(PERMISSIONS.costApprove)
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

    const line = totals(found(saved, 'No such cost'));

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

const remove = writes(PERMISSIONS.costManage)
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
