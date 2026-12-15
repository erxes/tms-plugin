import { type AnyColumn, and, eq, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { destinations, type PlaceTable, tourCategories } from '#/db/schema/places.ts';

// How the two lists tie to tours: by name, ignoring case, in `tms_tours.destinations` (in order)
// and `tms_tours.category`. Tours keep the names; the lists keep each name's picture and words.

type Name = SQL | AnyColumn | string;

const text = (name: Name) => (typeof name === 'string' ? sql`${name}::text` : sql`${name}`);

const renamedPlaces = (from: string, to: string) =>
  sql`array(select case when lower(place) = lower(${from}::text) then ${to}::text else place end from unnest(${tours.destinations}) with ordinality as listed(place, n) order by n)`;

export interface PlaceUse {
  table: PlaceTable;
  /** Tours that use the name. */
  uses: (name: Name) => SQL;
  /** A tour's own fields with `from` renamed `to`. */
  renamed: (
    from: string,
    to: string,
  ) => Partial<Record<'destinations' | 'destination' | 'category', SQL>>;
}

export const DESTINATION_USE: PlaceUse = {
  table: destinations,
  uses: (name) =>
    sql`exists (select 1 from unnest(${tours.destinations}) as place where lower(place) = lower(${text(name)}))`,
  renamed: (from, to) => ({
    destinations: renamedPlaces(from, to),
    destination: sql`left(array_to_string(${renamedPlaces(from, to)}, ', '), 200)`,
  }),
};

export const CATEGORY_USE: PlaceUse = {
  table: tourCategories,
  uses: (name) => sql`lower(${tours.category}) = lower(${text(name)})`,
  renamed: (_from, to) => ({ category: sql`${to}::text` }),
};

/** How many tours use each row's name, for a select. */
export const toursUsing = (use: PlaceUse) =>
  sql<number>`(select count(*)::int from ${tours} where ${use.uses(use.table.name)})`.mapWith(
    Number,
  );

/**
 * Adds the names a tour was saved with that the lists lack, so each list stays complete for tours
 * written by any client. A name already listed, in any case, is left as it is.
 */
export const keepListed = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  tour: { destinations: string[]; category: string },
) => {
  const row = (name: string) => ({ orgId: member.orgId, name, createdBy: member.userId });
  const places = tour.destinations.filter(Boolean).map(row);

  if (places.length) await tx.insert(destinations).values(places).onConflictDoNothing();

  if (tour.category) {
    await tx.insert(tourCategories).values(row(tour.category)).onConflictDoNothing();
  }
};

/** Whether the destination's picture is `fileId`, so its website may show it. */
export const destinationShows = async (tx: Tx, id: string, fileId: string) => {
  const [row] = await tx
    .select({ id: destinations.id })
    .from(destinations)
    .where(and(eq(destinations.id, id), eq(destinations.imageId, fileId)));

  return Boolean(row);
};
