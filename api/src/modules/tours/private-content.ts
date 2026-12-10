import { createHash } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql, type SQLWrapper } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { itineraries, tours } from '#/db/schema/catalog.ts';
import { refuse } from '../shared.ts';

/** A stable label in every language, from the tour ID alone. The original row is kept for history. */
export const fitTitle = (id: string) =>
  `FIT-${createHash('sha256').update(id).digest('hex').slice(0, 12).toUpperCase()}`;

const privateTour = eq(tours.kind, 'private');
const safeTitle = sql<string>`'FIT-' || upper(left(encode(sha256(convert_to(${tours.id}, 'UTF8')), 'hex'), 12))`;

export const displayTourName = sql<string>`case when ${privateTour} then ${safeTitle} else ${tours.name} end`;

const hidePrivateText = (column: SQLWrapper) =>
  sql<string>`case when ${privateTour} then '' else ${column} end`;

const hidePrivateWords = (column: SQLWrapper) =>
  sql<string[]>`case when ${privateTour} then '{}'::text[] else ${column} end`;

/** FIT quote text can be personal. Search and browse use only the neutral identity and structured facts. */
export const tourListIdentity = {
  name: displayTourName,
  description: hidePrivateText(tours.description),
  destination: hidePrivateText(tours.destination),
  destinations: hidePrivateWords(tours.destinations),
  category: hidePrivateText(tours.category),
  difficulty: hidePrivateText(tours.difficulty),
  summary: hidePrivateText(tours.summary),
  highlights: hidePrivateWords(tours.highlights),
  included: hidePrivateWords(tours.included),
  excluded: hidePrivateWords(tours.excluded),
  importantInfo: hidePrivateText(tours.importantInfo),
  terms: hidePrivateText(tours.terms),
  seoTitle: hidePrivateText(tours.seoTitle),
  seoDescription: hidePrivateText(tours.seoDescription),
};

export const mayReadFitContent = (member: PluginMember) =>
  member.can(PERMISSIONS.bookingView) || member.can(PERMISSIONS.enquiryView);

export const assertFitContent = async (tx: Tx, member: PluginMember, tourId: string) => {
  if (mayReadFitContent(member)) return;

  const [tour] = await tx.select({ kind: tours.kind }).from(tours).where(eq(tours.id, tourId));

  if (tour?.kind === 'private')
    throw refuse('FORBIDDEN', 'Private FIT content requires booking or enquiry access.');
};

export const assertFitItinerary = async (tx: Tx, member: PluginMember, itineraryId: string) => {
  if (mayReadFitContent(member)) return;

  const [itinerary] = await tx
    .select({ tourId: itineraries.tourId })
    .from(itineraries)
    .where(eq(itineraries.id, itineraryId));

  if (itinerary) await assertFitContent(tx, member, itinerary.tourId);
};
