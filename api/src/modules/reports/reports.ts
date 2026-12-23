import { and, asc, count, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { reads } from '#/orpc.ts';
import { departureInChannel, seatsForView, listedOn } from '../distribution/allocation.ts';
import { attention } from './attention.ts';
import { Id } from '../shared.ts';
import {
  departureProfitability,
  profitability,
  profitabilityOf,
  Range,
  seatTaking,
  type ReportRow,
} from './profitability.ts';

// Operational figures: TMS is their source of truth. The ledger and
// financial statements belong to accounting.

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
      plannedMargin: sumOf(mine, (row) => row.plannedMargin),
      actualMargin: mine.some((row) => row.actualMargin === null)
        ? null
        : sumOf(mine, (row) => row.actualMargin ?? 0),
      fxReviewCosts: sumOf(mine, (row) => row.fxReviewCosts),
    };
  });

/** One screen of the business: what is selling, what leaves soon, what is ready and what it earns. */
const overview = reads(PERMISSIONS.view)
  .route({
    summary:
      'Count seats, bookings, ready departures, open incidents and overdue tasks between two YYYY-MM-DD dates, optionally for one channel. Margin is for all channels together',
  })
  .input(Range.omit({ tourId: true }).extend({ channelId: Id.optional() }))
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
            plannedMargin: z.int(),
            actualMargin: z.int().nullable(),
            fxReviewCosts: z.int(),
          }),
        )
        .nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const { channelId } = input;
    const scoped = departureInChannel(tx, channelId);

    const [active] = await tx
      .select({ value: count() })
      .from(tours)
      .where(
        and(
          eq(tours.status, 'published'),
          eq(tours.kind, 'product'),
          channelId ? listedOn(tx, channelId) : undefined,
        ),
      );

    const upcoming = await tx
      .select({ id: departures.id, capacity: departures.capacity, readyAt: departures.readyAt })
      .from(departures)
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          ne(departures.status, 'cancelled'),
          scoped,
        ),
      );

    const seats = await seatsForView(tx, upcoming, channelId);

    const byStatus = await tx
      .select({ status: bookings.status, value: count() })
      .from(bookings)
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          channelId ? eq(bookings.channelId, channelId) : undefined,
        ),
      )
      .groupBy(bookings.status);

    const [open] = await tx
      .select({
        incidents: sql<number>`count(*) filter (where ${tasks.kind} = 'incident')`.mapWith(Number),
        overdue:
          sql<number>`count(*) filter (where ${tasks.supplierCommitmentId} is null and ${tasks.dueAt} < now())`.mapWith(
            Number,
          ),
      })
      .from(tasks)
      .innerJoin(departures, eq(departures.id, tasks.departureId))
      .where(
        and(
          gte(departures.startDate, input.from),
          lte(departures.startDate, input.to),
          ne(departures.status, 'cancelled'),
          scoped,
          inArray(tasks.status, ['pending', 'in_progress', 'blocked']),
        ),
      );

    // Costs belong to the whole departure. A channel reports revenue and commission via channelSales.
    const rows =
      !channelId && member.can(PERMISSIONS.costView) ? await profitabilityOf(tx, input) : null;

    return {
      activeTours: active?.value ?? 0,
      departures: upcoming.length,
      soldOut: seats.filter((row) => row.soldOut).length,
      ready: upcoming.filter((row) => row.readyAt !== null).length,
      capacity: seats.reduce((total, row) => total + row.capacity, 0),
      passengers: seats.reduce((total, row) => total + row.confirmedSeats, 0),
      heldSeats: seats.reduce((total, row) => total + row.heldSeats, 0),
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

export const reportProcedures = {
  profitability,
  departureProfitability,
  overview,
  attention,
  channelSales,
};
