import { QueryBoolean } from '@erxes/core-contract';
import { escapeLike } from '@erxes/plugin-sdk/filter';
import { and, eq, gte, ilike, inArray, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { departures, TOUR_MARKETS, tours } from '#/db/schema/catalog.ts';
import { Short } from '#/modules/shared.ts';
import { publishedList, publishedText } from '#/modules/tours/revisions.ts';
import { offered } from './onSale.ts';

// What a website's visitors filter the catalogue by. Each filter reads the tour as published, and
// month and availability read the departures on sale, as the departure routes do.

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month is YYYY-MM');

const Days = z.coerce.number().int().min(1).max(365);

export const TourFilters = z.object({
  search: Short.optional().meta({ description: 'In the name, destinations, summary or category' }),
  destination: Short.optional().meta({ description: 'One of the facets’ destinations' }),
  category: Short.optional(),
  market: z.enum(TOUR_MARKETS).optional(),
  month: Month.optional().meta({ description: 'Has a departure on sale starting that month' }),
  minDays: Days.optional(),
  maxDays: Days.optional(),
  available: QueryBoolean.optional().meta({
    description: 'Only tours with a departure on sale that still has seats',
  }),
  ids: z
    .string()
    .regex(/^[\w-]+(,[\w-]+){0,11}$/, 'Up to 12 tour ids, comma-separated')
    .optional()
    .meta({
      description: 'Only these tours (comma-separated, up to 12): a website’s featured list',
    }),
});

type Filters = z.infer<typeof TourFilters>;

const nextMonth = (month: string) => {
  const [year = 0, number = 1] = month.split('-').map(Number);

  return number === 12 ? `${year + 1}-01-01` : `${year}-${String(number + 1).padStart(2, '0')}-01`;
};

/** The tours with a departure on sale that month (and with seats, when `available`). */
const sellingTours = async (tx: Tx, channelId: string, { month, available }: Filters) => {
  const sold = await offered(
    tx,
    channelId,
    month
      ? and(gte(departures.startDate, `${month}-01`), lt(departures.startDate, nextMonth(month)))
      : undefined,
    10_000,
  );

  const ids = [
    ...new Set(
      sold.filter((departure) => !available || !departure.soldOut).map((one) => one.tourId),
    ),
  ];

  return ids.length ? inArray(tours.id, ids) : sql`false`;
};

/** The filters as conditions on `tours`, beside `sold`. */
export const filtersOf = async (tx: Tx, channelId: string, filters: Filters) => {
  const pattern = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  const conditions: (SQL | undefined)[] = [
    pattern
      ? or(
          ilike(publishedText('name'), pattern),
          ilike(publishedText('destination'), pattern),
          ilike(publishedText('summary'), pattern),
          ilike(publishedText('category'), pattern),
        )
      : undefined,
    filters.destination
      ? sql`${publishedList('destinations')} @> ${JSON.stringify([filters.destination])}::jsonb`
      : undefined,
    filters.category ? eq(publishedText('category'), filters.category) : undefined,
    filters.market ? eq(tours.market, filters.market) : undefined,
    filters.minDays ? gte(tours.durationDays, filters.minDays) : undefined,
    filters.maxDays ? lte(tours.durationDays, filters.maxDays) : undefined,
    filters.month || filters.available ? await sellingTours(tx, channelId, filters) : undefined,
    filters.ids ? inArray(tours.id, filters.ids.split(',')) : undefined,
  ];

  return and(...conditions);
};
