import { and, asc, count, desc, eq, gte, inArray, lte, ne, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { costs, tasks } from '#/db/schema/operations.ts';
import { bookings, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { reads } from '#/orpc.ts';
import { seatCounts } from '../departures/capacity.ts';
import { CURRENCIES, Day, digitsOf, Id } from '../shared.ts';

// Operational figures: TMS is their source of truth. The ledger and
// financial statements belong to accounting.

const Range = z.object({ from: Day, to: Day, tourId: Id.optional() });

const seatTaking = sql.raw(SEAT_TAKING.map((status) => `'${status}'`).join(', '));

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
  plannedCost: z.int(),
  actualCost: z.int().nullable(),
  /** Each line's actual where recorded, its plan otherwise. */
  cost: z.int(),
  unrecordedCosts: z.int(),
  /** Revenue less commission and cost. */
  margin: z.int(),
});

/** A sum over the departure's bookings (`b`): the seat-taking ones unless `all`. */
const fromBookings = (aggregate: SQL, seatTakingOnly = true) =>
  sql<number>`(select ${aggregate} from ${bookings} b where b.departure_id = ${departures.id}${
    seatTakingOnly ? sql` and b.status in (${seatTaking})` : sql``
  })`.mapWith(Number);

const digitsCases = sql.raw(
  CURRENCIES.filter((code) => digitsOf(code) !== 2)
    .map((code) => `when '${code}' then ${digitsOf(code)}`)
    .join(' '),
);

const digitsIn = (currency: SQL) => sql`(case ${currency} ${digitsCases} else 2 end)`;

const lineRate = sql`(c.exchange_rate * power(10::numeric, ${digitsIn(sql`${tours.currency}`)} - ${digitsIn(sql`c.currency`)}))`;

/** A sum over the departure's cost lines (`c`). */
const fromCosts = (aggregate: SQL) =>
  sql<number>`(select ${aggregate} from ${costs} c where c.departure_id = ${departures.id})`.mapWith(
    Number,
  );

/** Revenue, cost and margin per departure starting in the range. */
const profitabilityOf = async (tx: Tx, range: z.infer<typeof Range>) => {
  const rows = await tx
    .select({
      departureId: departures.id,
      code: departures.code,
      tourId: tours.id,
      tourName: tours.name,
      startDate: departures.startDate,
      status: departures.status,
      currency: tours.currency,
      capacity: departures.capacity,
      bookings: fromBookings(sql`count(*)`),
      revenue: fromBookings(sql`coalesce(sum(b.total_amount), 0)`),
      commission: fromBookings(sql`coalesce(sum((b.price->>'commission')::bigint), 0)`),
      paid: fromBookings(sql`coalesce(sum(b.paid_amount - b.refunded_amount), 0)`, false),
      plannedCost: fromCosts(
        sql`coalesce(sum(round(c.planned_quantity * c.planned_unit_cost * ${lineRate})), 0)`,
      ),
      actualCost: sql<
        number | null
      >`(select sum(round(c.actual_quantity * c.actual_unit_cost * ${lineRate})) from ${costs} c where c.departure_id = ${departures.id} and c.status <> 'planned')`.mapWith(
        (value) => (value === null ? null : Number(value)),
      ),
      cost: fromCosts(
        sql`coalesce(sum(round(coalesce(c.actual_quantity * c.actual_unit_cost, c.planned_quantity * c.planned_unit_cost) * ${lineRate})), 0)`,
      ),
      unrecordedCosts: fromCosts(sql`count(*) filter (where c.status = 'planned')`),
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .where(
      and(
        gte(departures.startDate, range.from),
        lte(departures.startDate, range.to),
        range.tourId ? eq(departures.tourId, range.tourId) : undefined,
        ne(departures.status, 'cancelled'),
      ),
    )
    // Every departure in the range: the totals and the CSV export add them all up.
    .orderBy(asc(departures.startDate), asc(departures.id));

  const seats = await seatCounts(
    tx,
    rows.map((row) => row.departureId),
  );

  return rows.map((row) => ({
    ...row,
    passengers: seats.get(row.departureId)?.confirmed ?? 0,
    margin: row.revenue - row.commission - row.cost,
  }));
};

const profitability = reads(PERMISSIONS.costView)
  .route({
    summary:
      'Report revenue, commission, paid, cost and margin in minor units per departure starting between two YYYY-MM-DD dates',
  })
  .input(Range)
  .output(z.array(Row))
  .handler(async ({ input, context: { tx } }) => profitabilityOf(tx, input));

type ReportRow = z.infer<typeof Row>;

const sumOf = (rows: ReportRow[], pick: (row: ReportRow) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

/** Totals per currency: tours may sell in different ones. */
const moneyByCurrency = (rows: ReportRow[]) =>
  [...new Set(rows.map((row) => row.currency))].map((currency) => {
    const mine = rows.filter((row) => row.currency === currency);

    return {
      currency,
      revenue: sumOf(mine, (row) => row.revenue),
      plannedCost: sumOf(mine, (row) => row.plannedCost),
      actualCost: sumOf(mine, (row) => row.actualCost ?? 0),
      cost: sumOf(mine, (row) => row.cost),
      margin: sumOf(mine, (row) => row.margin),
    };
  });

/** One screen of the business: what is selling, what leaves soon, what is ready and what it earns. */
const overview = reads(PERMISSIONS.view)
  .route({
    summary:
      'Count seats, bookings, ready departures, open incidents and overdue tasks between two YYYY-MM-DD dates, with money if allowed',
  })
  .input(Range.omit({ tourId: true }))
  .output(
    z.object({
      activeTours: z.int(),
      departures: z.int(),
      soldOut: z.int(),
      ready: z.int(),
      capacity: z.int(),
      passengers: z.int(),
      heldSeats: z.int(),
      bookingsByStatus: z.record(z.string(), z.int()),
      openIncidents: z.int(),
      overdueTasks: z.int(),
      /** Money per currency, only for members who may see costs. */
      money: z
        .array(
          z.object({
            currency: z.string(),
            revenue: z.int(),
            plannedCost: z.int(),
            actualCost: z.int(),
            cost: z.int(),
            margin: z.int(),
          }),
        )
        .nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const [active] = await tx
      .select({ value: count() })
      .from(tours)
      .where(and(eq(tours.status, 'published'), eq(tours.kind, 'product')));

    const upcoming = await tx
      .select({ id: departures.id, capacity: departures.capacity, readyAt: departures.readyAt })
      .from(departures)
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          ne(departures.status, 'cancelled'),
        ),
      );

    const seats = await seatCounts(
      tx,
      upcoming.map((row) => row.id),
    );

    const byStatus = await tx
      .select({ status: bookings.status, value: count() })
      .from(bookings)
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .where(and(gte(departures.startDate, input.from), lte(departures.startDate, input.to)))
      .groupBy(bookings.status);

    const [open] = await tx
      .select({
        incidents: sql<number>`count(*) filter (where ${tasks.kind} = 'incident')`.mapWith(Number),
        overdue: sql<number>`count(*) filter (where ${tasks.dueAt} < now())`.mapWith(Number),
      })
      .from(tasks)
      .innerJoin(departures, eq(departures.id, tasks.departureId))
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          ne(departures.status, 'cancelled'),
          inArray(tasks.status, ['pending', 'in_progress', 'blocked']),
        ),
      );

    const all = [...seats.values()];
    const rows = member.can(PERMISSIONS.costView) ? await profitabilityOf(tx, input) : null;

    return {
      activeTours: active?.value ?? 0,
      departures: upcoming.length,
      soldOut: upcoming.filter((row) => {
        const taken = seats.get(row.id);

        return taken !== undefined && taken.confirmed + taken.held >= row.capacity;
      }).length,
      ready: upcoming.filter((row) => row.readyAt !== null).length,
      capacity: upcoming.reduce((total, row) => total + row.capacity, 0),
      passengers: all.reduce((total, row) => total + row.confirmed, 0),
      heldSeats: all.reduce((total, row) => total + row.held, 0),
      bookingsByStatus: Object.fromEntries(byStatus.map((row) => [row.status, row.value])),
      openIncidents: open?.incidents ?? 0,
      overdueTasks: open?.overdue ?? 0,
      money: rows && moneyByCurrency(rows),
    };
  });

const taking = sql`${bookings.status} in (${seatTaking})`;

const channelSales = reads(PERMISSIONS.costView)
  .route({
    summary:
      'Report bookings, cancellations, revenue and commission in minor units per sales channel and currency, by departure dates, for one tour or channel',
  })
  .input(Range.extend({ channelId: Id.optional() }))
  .output(
    z.array(
      z.object({
        channelId: z.string().nullable(),
        channelName: z.string().nullable(),
        channel: z.string(),
        currency: z.string(),
        bookings: z.int(),
        cancelled: z.int(),
        revenue: z.int(),
        commission: z.int(),
      }),
    ),
  )
  .handler(async ({ input, context: { tx } }) => {
    const revenue = sql<number>`coalesce(sum(${bookings.totalAmount}) filter (where ${taking}), 0)`;

    return tx
      .select({
        channelId: bookings.channelId,
        channelName: channels.name,
        channel: bookings.channel,
        currency: bookings.currency,
        bookings: sql<number>`count(*) filter (where ${taking})`.mapWith(Number),
        cancelled: sql<number>`count(*) filter (where ${bookings.status} = 'cancelled')`.mapWith(
          Number,
        ),
        revenue: revenue.mapWith(Number),
        commission:
          sql<number>`coalesce(sum((${bookings.price}->>'commission')::bigint) filter (where ${taking}), 0)`.mapWith(
            Number,
          ),
      })
      .from(bookings)
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .leftJoin(channels, eq(channels.id, bookings.channelId))
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          input.tourId ? eq(bookings.tourId, input.tourId) : undefined,
          input.channelId ? eq(bookings.channelId, input.channelId) : undefined,
        ),
      )
      .groupBy(bookings.channelId, channels.name, bookings.channel, bookings.currency)
      .orderBy(desc(revenue), asc(bookings.channel));
  });

export const reportProcedures = { profitability, overview, channelSales };
