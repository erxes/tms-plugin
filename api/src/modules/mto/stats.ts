import { createHash } from 'node:crypto';
import { and, count, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { Stats } from './protocol.ts';

/** The bookings whose passengers MTO counts as served. */
const COUNTED = ['confirmed', 'in_progress', 'completed'] as const;

/** Sent each time, so late confirmations and cancellations correct what MTO holds. */
const MONTHS = 13;

const NAME_MAX = 100;

/** The last `MONTHS` months up to `today`'s, oldest first: `2026-12`. */
const monthsUpTo = (today: string) => {
  const current = Temporal.PlainYearMonth.from(today.slice(0, 7));

  return Array.from({ length: MONTHS }, (_, index) =>
    current.subtract({ months: MONTHS - 1 - index }).toString(),
  );
};

const nextMonth = (month: string) =>
  Temporal.PlainYearMonth.from(month).add({ months: 1 }).toString();

/**
 * A passenger's nationality as MTO takes it. TMS keeps free text: two letters are taken as the
 * ISO code, anything else as the name, and nothing as `Unknown`.
 */
const countryOf = (nationality: string) => {
  const text = nationality.trim();

  if (/^[A-Za-z]{2}$/.test(text)) return { code: text.toUpperCase(), name: text.toUpperCase() };

  return { code: '', name: text.slice(0, NAME_MAX) || 'Unknown' };
};

type Country = ReturnType<typeof countryOf> & { count: number };

/** Adds up rows that name the same country, ordered by code then name. */
const addedUp = (rows: { nationality: string; passengers: number }[]) => {
  const countries = new Map<string, Country>();

  for (const row of rows) {
    const country = countryOf(row.nationality);
    const key = `${country.code}|${country.name}`;
    const counted = countries.get(key)?.count ?? 0;

    countries.set(key, { ...country, count: counted + row.passengers });
  }

  return [...countries.values()].toSorted(
    (a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name),
  );
};

/**
 * The tourists the organisation served in each of the last 13 months, by country: each passenger
 * of a confirmed, in-progress or completed booking, in the month its departure starts. A month
 * without any is sent empty, so MTO clears it.
 */
export const buildStats = async (tx: Tx, now = new Date()): Promise<Stats> => {
  const months = monthsUpTo(dayIn(await timezoneOf(tx), now));
  const first = months[0] ?? '';
  const last = months.at(-1) ?? '';
  const month = sql<string>`to_char(${departures.startDate}, 'YYYY-MM')`;
  const nationality = sql<string>`coalesce(${customers.nationality}, ${passengers.typedNationality}, '')`;

  const rows = await tx
    .select({ month, nationality, passengers: count() })
    .from(passengers)
    .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
    .innerJoin(departures, eq(departures.id, passengers.departureId))
    .leftJoin(customers, eq(customers.customerId, passengers.customerId))
    .where(
      and(
        inArray(bookings.status, [...COUNTED]),
        gte(departures.startDate, `${first}-01`),
        lt(departures.startDate, `${nextMonth(last)}-01`),
      ),
    )
    .groupBy(month, nationality);

  return Stats.parse({
    sentAt: now.toISOString(),
    months: months.map((key) => ({
      month: key,
      countries: addedUp(rows.filter((row) => row.month === key)),
    })),
  });
};

/** What the counts hash to, `sentAt` aside: equal hashes mean MTO holds them already. */
export const statsHash = ({ months }: Stats) =>
  createHash('sha256').update(JSON.stringify(months)).digest('hex');
