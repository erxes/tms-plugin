import type { Tx } from '#/db/client.ts';
import { publishedItinerary } from './itineraries.ts';
import { latestRevision } from './revisions.ts';

/** An explicitly chosen departure version wins. Otherwise use the tour's approved version. */
export const approvedItinerary = async (tx: Tx, tourId: string, chosen?: string | null) => {
  if (chosen) return (await publishedItinerary(tx, tourId, chosen))?.id ?? null;

  const revision = await latestRevision(tx, tourId);

  return revision ? revision.itineraryId : ((await publishedItinerary(tx, tourId))?.id ?? null);
};
