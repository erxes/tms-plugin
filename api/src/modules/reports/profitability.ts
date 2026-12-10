import { and, asc, eq, gte, inArray, lte, ne, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings, payments, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { costs } from '#/db/schema/operations.ts';
import { supplierPayables } from '#/db/schema/payables.ts';
import { readsSnapshot } from '#/orpc.ts';
import { costValuation } from '../costing/valuation.ts';
import { seatCounts } from '../departures/capacity.ts';
import { remainingValue } from '../payables/model.ts';
import { Day, found, Id } from '../shared.ts';
import { displayTourName } from '../tours/private-content.ts';

export const Range = z.object({ from: Day, to: Day, tourId: Id.optional() });

export const seatTaking = sql.raw(SEAT_TAKING.map((status) => `'${status}'`).join(', '));

const Row = z.object({
  departureId: z.string(),
  code: z.string(),
  tourId: z.string(),
  tourName: z.string(),
  startDate: z.string(),
  status: z.string(),
  currency: z.string(),
  capacity: z.int(),
  passengers: z.int(),
  bookings: z.int(),
  revenue: z.int(),
  commission: z.int(),
  paid: z.int(),
  invoiced: z.int(),
  cashReceived: z.int(),
  cashRefunded: z.int(),
  outstandingPayables: z.int().nullable(),
  plannedCost: z.int(),
  actualCost: z.int().nullable(),
  /** Each line's actual where recorded, its plan otherwise. */
  cost: z.int(),
  unrecordedCosts: z.int(),
  fxReviewCosts: z.int(),
  plannedMargin: z.int(),
  actualMargin: z.int().nullable(),
  costVariance: z.int().nullable(),
  /** Revenue less commission and cost. */
  margin: z.int(),
});

/** A sum over the departure's bookings (`b`): the seat-taking ones unless `all`. */
const fromBookings = (aggregate: SQL, seatTakingOnly = true) =>
  sql<number>`(select ${aggregate} from ${bookings} b where b.departure_id = ${departures.id}${
    seatTakingOnly ? sql` and b.status in (${seatTaking})` : sql``
  })`.mapWith(Number);

const costTotals = (tx: Tx) => {
  const { planned, actual, review } = costValuation(sql`${tours.currency}`);

  return tx
    .select({
      plannedCost: sql`coalesce(sum(${planned}), 0)`.mapWith(Number).as('planned_cost'),
      actualCost: sql<number | null>`sum(${actual})`
        .mapWith((value) => (value === null ? null : Number(value)))
        .as('actual_cost'),
      cost: sql`coalesce(sum(coalesce(${actual}, ${planned})), 0)`
        .mapWith(Number)
        .as('estimated_cost'),
      unrecordedCosts:
        sql`count(*) filter (where ${costs.actualQuantity} is null or ${costs.actualUnitCost} is null)`
          .mapWith(Number)
          .as('unrecorded_costs'),
      fxReviewCosts: sql`count(*) filter (where ${review})`.mapWith(Number).as('fx_review_costs'),
    })
    .from(costs)
    .where(eq(costs.departureId, departures.id))
    .as('cost_totals');
};

const invoices = sql<number>`(select coalesce(sum(${payments.amount}), 0) from ${payments}
  join ${bookings} on ${bookings.id} = ${payments.bookingId}
  where ${bookings.departureId} = ${departures.id} and ${payments.status} in ('pending','paid','refunded'))`.mapWith(
  Number,
);

const payablesFor = (tx: Tx) =>
  tx
    .select({
      outstanding: sql<number>`coalesce(sum(${remainingValue}), 0)`
        .mapWith(Number)
        .as('outstanding_payables'),
    })
    .from(supplierPayables)
    .where(
      and(
        eq(supplierPayables.departureId, departures.id),
        inArray(supplierPayables.state, ['approved', 'disputed']),
      ),
    )
    .as('payable_totals');

type Scope = z.infer<typeof Range> | { departureId: string };

const whereFor = (scope: Scope) =>
  'departureId' in scope
    ? eq(departures.id, scope.departureId)
    : and(
        gte(departures.startDate, scope.from),
        lte(departures.startDate, scope.to),
        scope.tourId ? eq(departures.tourId, scope.tourId) : undefined,
        ne(departures.status, 'cancelled'),
      );

/** One valuation for the period, departure panel and CSV. */
export const profitabilityOf = async (tx: Tx, scope: Scope, showPayables = false) => {
  const totals = costTotals(tx);
  const liabilities = payablesFor(tx);

  const query = tx
    .select({
      departureId: departures.id,
      code: departures.code,
      tourId: tours.id,
      tourName: displayTourName,
      startDate: departures.startDate,
      status: departures.status,
      currency: tours.currency,
      capacity: departures.capacity,
      bookings: fromBookings(sql`count(*)`),
      revenue: fromBookings(sql`coalesce(sum(b.total_amount), 0)`),
      commission: fromBookings(sql`coalesce(sum((b.price->>'commission')::bigint), 0)`),
      paid: fromBookings(sql`coalesce(sum(b.paid_amount - b.refunded_amount), 0)`, false),
      invoiced: invoices,
      cashReceived: fromBookings(sql`coalesce(sum(b.paid_amount), 0)`, false),
      cashRefunded: fromBookings(sql`coalesce(sum(b.refunded_amount), 0)`, false),
      outstandingPayables: showPayables ? liabilities.outstanding : sql<null>`null`,
      plannedCost: totals.plannedCost,
      actualCost: totals.actualCost,
      cost: totals.cost,
      unrecordedCosts: totals.unrecordedCosts,
      fxReviewCosts: totals.fxReviewCosts,
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .innerJoinLateral(totals, sql`true`)
    .$dynamic();

  if (showPayables) query.innerJoinLateral(liabilities, sql`true`);

  const rows = await query
    .where(whereFor(scope))
    .orderBy(asc(departures.startDate), asc(departures.id));

  const seats = await seatCounts(
    tx,
    rows.map((row) => row.departureId),
  );

  return rows.map((row) => {
    const netRevenue = row.revenue - row.commission;
    const actual = row.unrecordedCosts === 0 ? row.actualCost : null;

    return {
      ...row,
      passengers: seats.get(row.departureId)?.confirmed ?? 0,
      margin: netRevenue - row.cost,
      plannedMargin: netRevenue - row.plannedCost,
      actualMargin: actual === null ? null : netRevenue - actual,
      costVariance: actual === null ? null : actual - row.plannedCost,
    };
  });
};

export const profitability = readsSnapshot(PERMISSIONS.costView)
  .route({
    summary:
      'Report revenue, commission, paid, cost and margin in minor units per departure starting between two YYYY-MM-DD dates',
  })
  .input(Range)
  .output(z.array(Row))
  .handler(({ input, context: { tx, member } }) =>
    profitabilityOf(tx, input, member.can(PERMISSIONS.supplierContract)),
  );

export const departureProfitability = readsSnapshot(PERMISSIONS.costView)
  .route({
    summary:
      'Read the cost, confirmed sales, issued invoice value, collected cash and payables of one departure',
  })
  .input(z.object({ departureId: Id }))
  .output(Row)
  .handler(async ({ input, context: { tx, member } }) =>
    found(
      (await profitabilityOf(tx, input, member.can(PERMISSIONS.supplierContract)))[0],
      'No such departure',
    ),
  );

export type ReportRow = z.infer<typeof Row>;
