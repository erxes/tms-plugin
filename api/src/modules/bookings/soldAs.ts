import { and, eq, lte, or, sql } from 'drizzle-orm';
import { db } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { tours } from '#/db/schema/catalog.ts';
import { tourRevisions } from '#/db/schema/content.ts';

/**
 * A revision applies until any higher version has been published. Taking the earliest
 * such timestamp also handles releases whose transactions started out of order.
 */
const revisions = db
  .select({
    tourId: tourRevisions.tourId,
    version: tourRevisions.version,
    createdAt: tourRevisions.createdAt,
    name: sql<string>`${tourRevisions.content} ->> 'name'`.as('sold_name'),
    until: sql<Date>`coalesce(min(${tourRevisions.createdAt}) over (
      partition by ${tourRevisions.tourId} order by ${tourRevisions.version} desc
      rows between unbounded preceding and 1 preceding
    ), 'infinity'::timestamptz)`.as('sold_until'),
  })
  .from(tourRevisions)
  .as('booking_revisions');

/** Version one covers older bookings too. Unpublished tours use their own name. */
export const soldAs = {
  revisions,
  match: and(
    eq(revisions.tourId, bookings.tourId),
    or(eq(revisions.version, 1), lte(revisions.createdAt, bookings.createdAt)),
    sql`${bookings.createdAt} < ${revisions.until}`,
  ),
  name: sql<string>`coalesce(${revisions.name}, ${tours.name})`,
};
