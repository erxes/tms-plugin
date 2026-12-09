import { desc, inArray, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { sold } from '#/public/catalog.ts';
import { publishedList, publishedText } from '#/modules/tours/revisions.ts';

/** The tours on sale on the channel, newest first, and their destinations: what a home page picks. */
export const choicesOf = async (tx: Tx, channelId: string) => {
  const rows = await tx
    .select({
      id: tours.id,
      name: publishedText('name'),
      code: tours.code,
      destinations: publishedList('destinations'),
    })
    .from(tours)
    .where(sold(tx, channelId))
    .orderBy(desc(tours.createdAt), desc(tours.id));

  const names = rows.flatMap((row) =>
    Array.isArray(row.destinations)
      ? row.destinations.filter((name): name is string => typeof name === 'string')
      : [],
  );

  return {
    tours: rows.map((row) => ({ id: row.id, name: row.name || row.code })),
    destinations: [...new Set(names)].toSorted((a, b) => a.localeCompare(b)),
  };
};

/**
 * Of the tours a website features, those not on sale on the channel now, by name: visitors no
 * longer see them, and the member should know. A tour gone altogether has no name.
 */
export const offSaleOf = async (tx: Tx, channelId: string, featured: string[]) => {
  if (!featured.length) return [];

  const rows = await tx
    .select({
      id: tours.id,
      name: publishedText('name'),
      code: tours.code,
      selling: sql<boolean>`coalesce(${sold(tx, channelId)}, false)`,
    })
    .from(tours)
    .where(inArray(tours.id, featured));

  const found = new Map(rows.map((row) => [row.id, row]));

  return featured.flatMap((id) => {
    const tour = found.get(id);

    return tour?.selling ? [] : [{ id, name: tour ? tour.name || tour.code : '' }];
  });
};
