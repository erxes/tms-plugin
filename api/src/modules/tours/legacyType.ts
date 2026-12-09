import { logger } from '#/logger.ts';
import { and, asc, eq, ne } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { type TOUR_MARKETS, type TOUR_SCHEDULINGS, tours } from '#/db/schema/catalog.ts';

/**
 * The retired free-text `tour_type`, moved to `scheduling` or `market` where its words name one
 * of them exactly. Anything else stays in the column, untouched, for a person to decide.
 */
const SCHEDULING: Record<string, (typeof TOUR_SCHEDULINGS)[number]> = {
  scheduled: 'scheduled',
  хуваарьт: 'scheduled',
  'on request': 'on_request',
  onrequest: 'on_request',
  захиалгаар: 'on_request',
};

const MARKET: Record<string, (typeof TOUR_MARKETS)[number]> = {
  inbound: 'inbound',
  outbound: 'outbound',
  domestic: 'domestic',
  'дотогшоо чиглэсэн': 'inbound',
  'гадагшаа чиглэсэн': 'outbound',
  дотоодын: 'domestic',
};

/** `On_Request ` → `on request`. */
const wordsOf = (value: string) =>
  value
    .toLowerCase()
    .replaceAll(/[\s_-]+/g, ' ')
    .trim();

/**
 * Moves each tour's legacy type to the field it names and clears it, so a later run finds nothing
 * to move and never overrides what a member chose since. A market a member already set is kept,
 * and a different one in the old text leaves the text for a person to read.
 */
export const moveTourTypes = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const typed = await tx
      .select({ id: tours.id, tourType: tours.tourType, market: tours.market })
      .from(tours)
      .where(ne(tours.tourType, ''))
      .orderBy(asc(tours.createdAt), asc(tours.id));

    const moves = typed.flatMap((tour) => {
      const words = wordsOf(tour.tourType);
      const scheduling = SCHEDULING[words];
      const market = MARKET[words];

      if (!scheduling && (!market || (tour.market !== null && tour.market !== market))) return [];

      return [
        {
          tour,
          set: { tourType: '', ...(scheduling && { scheduling }), ...(market && { market }) },
        },
      ];
    });

    await inOrder(moves, async ({ tour, set }) => {
      await tx
        .update(tours)
        .set(set)
        .where(and(eq(tours.id, tour.id), eq(tours.tourType, tour.tourType)));

      logger.info({ orgId, tourId: tour.id, tourType: tour.tourType }, 'tour type moved');
    });

    return moves.length;
  });
