import type { PluginMember } from '@erxes/plugin-sdk';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  max,
  notExists,
  type SQL,
  sql,
} from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { itineraries, tours } from '#/db/schema/catalog.ts';
import {
  type RevisionContent,
  tourMedia,
  tourRevisions,
  tourTranslations,
} from '#/db/schema/content.ts';
import { displayTourName } from './private-content.ts';
import { say } from '#/sentences.ts';
import { found } from '../shared.ts';
import { reviewedTourChanged, tourReviewToken } from './review.ts';

const { orgId: _orgId, ...columns } = getTableColumns(tourRevisions);

export const Revision = createSelectSchema(tourRevisions).omit({ orgId: true });

export type RevisionRow = Omit<typeof tourRevisions.$inferSelect, 'orgId'>;

/**
 * The tour's id, named with its table: in a query of `tours` alone drizzle leaves columns bare, and
 * inside a subquery of revisions a bare `id` would be the revision's.
 */
const tourIdOf = sql`${tours}.${sql.identifier('id')}`;

/**
 * A field of the tour as the public reads it: its latest published revision's, or its own until it
 * has one (a tour published before revisions, unchanged since). Needs `tours` in the query.
 */
export const publishedText = (
  field: 'name' | 'destination' | 'summary' | 'category',
): SQL<string> =>
  sql<string>`coalesce((select ${tourRevisions.content} ->> ${field} from ${tourRevisions} where ${tourRevisions.tourId} = ${tourIdOf} order by ${tourRevisions.version} desc limit 1), ${tours[field]})`;

/** A list field of the tour as the public reads it, as a JSON array (see `publishedText`). */
export const publishedList = (field: 'destinations'): SQL =>
  sql`coalesce((select ${tourRevisions.content} -> ${field} from ${tourRevisions} where ${tourRevisions.tourId} = ${tourIdOf} order by ${tourRevisions.version} desc limit 1), to_jsonb(${tours[field]}))`;

/** The pictures of the tour's latest published revision, as a JSON array; none before one. */
export const publishedPictures: SQL = sql`coalesce((select ${tourRevisions.content} -> 'pictures' from ${tourRevisions} where ${tourRevisions.tourId} = ${tourIdOf} order by ${tourRevisions.version} desc limit 1), '[]'::jsonb)`;

/**
 * The tour's name as the booking was sold under: the revision published when it was made, or the
 * first revision for a booking made before revisions (what the public read until then), or the
 * tour's own name for a tour never published (an office or private booking). Later revisions
 * never change it. Needs `bookings` and `tours` in the query.
 */
export const bookedTourName: SQL<string> = sql<string>`coalesce(
  (select ${tourRevisions.content} ->> 'name' from ${tourRevisions}
    where ${tourRevisions.tourId} = ${bookings.tourId} and ${tourRevisions.createdAt} <= ${bookings.createdAt}
    order by ${tourRevisions.version} desc limit 1),
  (select ${tourRevisions.content} ->> 'name' from ${tourRevisions}
    where ${tourRevisions.tourId} = ${bookings.tourId} order by ${tourRevisions.version} asc limit 1),
  ${tours.name})`;

/** The tour's fields a revision keeps: its public-facing content. */
const content = {
  id: tours.id,
  productImageIds: tours.productImageIds,
  code: tours.code,
  status: tours.status,
  kind: tours.kind,
  createdBy: tours.createdBy,
  contentLanguage: tours.contentLanguage,
  name: displayTourName,
  summary: tours.summary,
  description: tours.description,
  highlights: tours.highlights,
  included: tours.included,
  excluded: tours.excluded,
  importantInfo: tours.importantInfo,
  terms: tours.terms,
  seoTitle: tours.seoTitle,
  seoDescription: tours.seoDescription,
  destinations: tours.destinations,
  destination: tours.destination,
  category: tours.category,
  difficulty: tours.difficulty,
};

/** The latest published itinerary version: the one a revision shows. */
export const publishedItinerary = async (tx: Tx, tourId: string) =>
  (
    await tx
      .select({ id: itineraries.id })
      .from(itineraries)
      .where(and(eq(itineraries.tourId, tourId), eq(itineraries.status, 'published')))
      .orderBy(desc(itineraries.version))
      .limit(1)
  )[0]?.id ?? null;

/** The tour's public-facing content as staff have it now: what publishing would show. */
export const snapshotOf = async (tx: Tx, tourId: string) => {
  const { id, code, status, kind, createdBy, productImageIds, ...own } = found(
    (await tx.select(content).from(tours).where(eq(tours.id, tourId)))[0],
    'No such tour',
  );

  const translations = await tx
    .select({
      language: tourTranslations.language,
      name: tourTranslations.name,
      summary: tourTranslations.summary,
      description: tourTranslations.description,
      highlights: tourTranslations.highlights,
      included: tourTranslations.included,
      excluded: tourTranslations.excluded,
      importantInfo: tourTranslations.importantInfo,
      terms: tourTranslations.terms,
      seoTitle: tourTranslations.seoTitle,
      seoDescription: tourTranslations.seoDescription,
    })
    .from(tourTranslations)
    .where(eq(tourTranslations.tourId, id))
    .orderBy(asc(tourTranslations.language));

  const pictures = await tx
    .select({
      fileId: tourMedia.fileId,
      role: tourMedia.role,
      position: tourMedia.position,
      name: tourMedia.name,
      contentType: tourMedia.contentType,
      altMn: tourMedia.altMn,
      altEn: tourMedia.altEn,
      captionMn: tourMedia.captionMn,
      captionEn: tourMedia.captionEn,
      decorative: tourMedia.decorative,
    })
    .from(tourMedia)
    .where(eq(tourMedia.tourId, id))
    .orderBy(sql`${tourMedia.role} = 'cover' desc`, asc(tourMedia.position), asc(tourMedia.id));

  const snapshot: RevisionContent = {
    ...own,
    ...(productImageIds !== null && { productImageIds }),
    // A tour from before the list (0025) is read by its joined text: the list is that text, split.
    destinations: own.destinations.length
      ? own.destinations
      : own.destination
          .split(',')
          .map((place) => place.trim())
          .filter(Boolean),
    translations,
    pictures,
  };

  return {
    tour: { id, code, status, kind, createdBy },
    snapshot,
    itineraryId: await publishedItinerary(tx, id),
  };
};

export const latestRevision = async (tx: Tx, tourId: string): Promise<RevisionRow | undefined> =>
  (
    await tx
      .select(columns)
      .from(tourRevisions)
      .where(eq(tourRevisions.tourId, tourId))
      .orderBy(desc(tourRevisions.version))
      .limit(1)
  )[0];

/** Each tour's latest revision, for lists: by tour id. */
export const latestRevisions = async (tx: Tx, tourIds: string[]) => {
  if (!tourIds.length) return new Map<string, RevisionRow>();

  const rows = await tx
    .selectDistinctOn([tourRevisions.tourId], columns)
    .from(tourRevisions)
    .where(inArray(tourRevisions.tourId, tourIds))
    .orderBy(tourRevisions.tourId, desc(tourRevisions.version));

  return new Map(rows.map((row) => [row.tourId, row]));
};

const insertRevision = async (
  tx: Tx,
  orgId: string,
  tourId: string,
  publishedBy: string,
  taken: Awaited<ReturnType<typeof snapshotOf>>,
) => {
  const [last] = await tx
    .select({ version: max(tourRevisions.version) })
    .from(tourRevisions)
    .where(eq(tourRevisions.tourId, tourId));

  const [saved] = await tx
    .insert(tourRevisions)
    .values({
      orgId,
      tourId,
      version: (last?.version ?? 0) + 1,
      content: taken.snapshot,
      itineraryId: taken.itineraryId,
      publishedBy,
    })
    .returning(columns);

  return found(saved, 'The revision was not saved');
};

/** The same reviewed content is published once, under the lock shared with tour edits. */
export const publishRevision = async (
  tx: Tx,
  member: PluginMember,
  tourId: string,
  reviewToken?: string,
) => {
  await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, tourId)).for('update');

  const taken = await snapshotOf(tx, tourId);
  const latest = await latestRevision(tx, tourId);
  const next = (latest?.version ?? 0) + 1;
  const reviewed = tourReviewToken(next, taken.snapshot, taken.itineraryId);
  const current = latest && tourReviewToken(latest.version, latest.content, latest.itineraryId);

  if (latest && reviewToken && reviewToken === current) return latest;

  if (reviewToken && reviewToken !== reviewed) throw reviewedTourChanged();

  const revision = await insertRevision(tx, member.orgId, tourId, member.userId, taken);
  const name = taken.snapshot.name;

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.tour.published',
    entityType: 'tour',
    entityId: tourId,
    payload: { tourId, code: taken.tour.code, name, version: revision.version },
    summary: say('tourPublished', { version: revision.version, tour: name }),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.tour.published',
    targetType: 'tms.tour',
    targetId: tourId,
    targetLabel: name,
    changes: { version: revision.version, itineraryId: revision.itineraryId },
  });

  return revision;
};

/**
 * Before a change to a published catalogue tour that has no revision yet (it was published before
 * revisions), keeps what the public reads now as its revision 1, so the change waits for the next
 * publish instead of showing at once. Call it first in the change's transaction, before any
 * write: it locks the tour, so a concurrent change, publish or link job waits, then finds the
 * revision and leaves it. Running it again does nothing.
 */
export const keepPublished = async (tx: Tx, orgId: string, tourId: string) => {
  const [tour] = await tx
    .select({ status: tours.status, kind: tours.kind, createdBy: tours.createdBy })
    .from(tours)
    .where(eq(tours.id, tourId))
    .for('update');

  if (!tour || tour.status !== 'published' || tour.kind !== 'product') return;

  if (await latestRevision(tx, tourId)) return;

  const taken = await snapshotOf(tx, tourId);

  await tx
    .insert(tourRevisions)
    .values({
      orgId,
      tourId,
      version: 1,
      content: taken.snapshot,
      itineraryId: taken.itineraryId,
      publishedBy: tour.createdBy,
    })
    .onConflictDoNothing();
};

const FIELDS = [
  'name',
  'summary',
  'description',
  'highlights',
  'included',
  'excluded',
  'importantInfo',
  'terms',
  'seoTitle',
  'seoDescription',
  'destinations',
  'category',
  'difficulty',
  'contentLanguage',
  'translations',
  'pictures',
  'productImageIds',
] as const;

export type ChangedField = (typeof FIELDS)[number] | 'itinerary';

export const CHANGED_FIELDS = [...FIELDS, 'itinerary'] as const;

/** A value as text with every object's keys in order: jsonb keeps keys in its own order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => a.localeCompare(b)))
      : inner,
  );

/** What staff have changed since the published revision: what publishing would show. */
export const unpublished = async (tx: Tx, tourId: string): Promise<ChangedField[]> => {
  const revision = await latestRevision(tx, tourId);

  if (!revision) return [];

  const now = await snapshotOf(tx, tourId);

  const same = (field: (typeof FIELDS)[number]) =>
    canonical(now.snapshot[field]) === canonical(revision.content[field]);

  return [
    ...FIELDS.filter((field) => !same(field)),
    ...(now.itineraryId === revision.itineraryId ? [] : (['itinerary'] as const)),
  ];
};

export const revisionsOf = (tx: Tx, tourId: string) =>
  tx
    .select(columns)
    .from(tourRevisions)
    .where(eq(tourRevisions.tourId, tourId))
    .orderBy(desc(tourRevisions.version));

/**
 * Gives every published catalogue tour without a revision (published before revisions) its
 * revision 1, so the public always reads a revision. One run does it; a later one finds none.
 */
export const reviseLegacy = async (orgId: string) => {
  const legacy = await withOrg(orgId, (tx) =>
    tx
      .select({ id: tours.id })
      .from(tours)
      .where(
        and(
          eq(tours.status, 'published'),
          eq(tours.kind, 'product'),
          notExists(
            tx
              .select({ id: tourRevisions.id })
              .from(tourRevisions)
              .where(eq(tourRevisions.tourId, tours.id)),
          ),
        ),
      ),
  );

  // One short transaction a tour: each locks only its own tour, as a change to it would.
  await inOrder(legacy, (tour) => withOrg(orgId, (tx) => keepPublished(tx, orgId, tour.id)));

  return legacy.length;
};
