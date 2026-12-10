import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { CONTENT_LANGUAGES, tours } from '#/db/schema/catalog.ts';
import { tourRevisions } from '#/db/schema/content.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id } from '../shared.ts';
import { FALLBACK_FIELDS, LocalWords, localized } from './content.ts';
import { programmeOf } from './programme.ts';
import { urlOf, wordsIn } from './pictures.ts';
import { assertPublishable } from './publishing.ts';
import {
  CHANGED_FIELDS,
  latestRevision,
  publishRevision,
  Revision,
  revisionsOf,
  snapshotOf,
  unpublished,
} from './revisions.ts';
import { publishedItinerary } from './itineraries.ts';
import { PublicDay } from './daySchema.ts';
import { assertFitContent, fitTitle } from './private-content.ts';
import { loadTour } from './tours.ts';
import { ContentToken, tourReviewToken } from './review.ts';

/**
 * Publishes the changes staff made to a published tour: its content as it is now becomes a new
 * revision, which the public reads from this transaction on.
 */
const publishChanges = writes(PERMISSIONS.tourPublish)
  .route({
    summary:
      "Publish a published tour's saved changes: its content now becomes a new revision the public reads",
  })
  .input(z.object({ id: Id, reviewToken: ContentToken.optional() }))
  .output(Revision.omit({ content: true }))
  .handler(async ({ input, context: { tx, member } }) => {
    await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, input.id)).for('update');

    const tour = await loadTour(tx, input.id);

    if (tour.status !== 'published' || tour.kind !== 'product') {
      throw conflict('Only a published catalogue tour has changes to publish: publish the tour');
    }

    await assertPublishable(tx, tour);

    const { content: _content, ...revision } = await publishRevision(
      tx,
      member,
      tour.id,
      input.reviewToken,
    );

    return revision;
  });

/** The tour's published revisions, newest first, for reference. */
const revisions = reads(PERMISSIONS.view)
  .route({
    summary: "A tour's published revisions, newest first, kept unchanged for reference",
  })
  .input(z.object({ id: Id }))
  .output(z.array(Revision.omit({ content: true })))
  .handler(async ({ input, context: { tx } }) =>
    (await revisionsOf(tx, input.id)).map(({ content: _content, ...revision }) => revision),
  );

/** What the public reads now, and what staff have changed since: what publishing would show. */
const revisionState = reads(PERMISSIONS.view)
  .route({
    summary: 'What the public reads of a tour now, and which fields staff have changed since',
  })
  .input(z.object({ id: Id }))
  .output(
    z.object({
      published: Revision.pick({ version: true, createdAt: true, publishedBy: true }).nullable(),
      changed: z.array(z.enum(CHANGED_FIELDS)),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const latest = await latestRevision(tx, input.id);

    return {
      published: latest
        ? { version: latest.version, createdAt: latest.createdAt, publishedBy: latest.publishedBy }
        : null,
      changed: await unpublished(tx, input.id),
    };
  });

const PreviewPicture = z.object({
  fileId: z.string(),
  url: z.string(),
  role: z.string(),
  alt: z.string(),
  caption: z.string(),
  decorative: z.boolean(),
});

/** The content to preview: a published revision's, or staff's as it is now. */
const sourceOf = async (tx: Tx, tourId: string, version: number | undefined) => {
  if (version === undefined) {
    const now = await snapshotOf(tx, tourId);
    const latest = await latestRevision(tx, tourId);
    const nextVersion = (latest?.version ?? 0) + 1;

    return {
      version: null,
      content: now.snapshot,
      itineraryId: now.itineraryId,
      review: {
        version: nextVersion,
        token: tourReviewToken(nextVersion, now.snapshot, now.itineraryId),
      },
    };
  }

  const revision = found(
    (
      await tx
        .select()
        .from(tourRevisions)
        .where(and(eq(tourRevisions.tourId, tourId), eq(tourRevisions.version, version)))
    )[0],
    'No such revision',
  );

  return { version, content: revision.content, itineraryId: revision.itineraryId, review: null };
};

/**
 * The tour as a customer would read it in one language: staff's draft, or a published version.
 * Fields not translated fall back to the tour's own language, and `fallback` names them, with
 * `itinerary` when any of the days' words do.
 */
const preview = reads(PERMISSIONS.view)
  .route({
    summary:
      "A tour as a customer would read it in one language, staff's draft or a published revision, with what fell back",
  })
  .input(
    z.object({
      id: Id,
      language: z.enum(CONTENT_LANGUAGES),
      version: z.int().min(1).optional(),
    }),
  )
  .output(
    z.object({
      version: z.int().nullable(),
      language: z.enum(CONTENT_LANGUAGES),
      contentLanguage: z.enum(CONTENT_LANGUAGES),
      words: LocalWords,
      fallback: z.array(z.enum(FALLBACK_FIELDS)),
      destinations: z.array(z.string()),
      pictures: z.array(PreviewPicture),
      itineraryId: z.string().nullable(),
      review: z.object({ version: z.int(), token: ContentToken }).nullable(),
      days: z.array(PublicDay),
      itineraryLanguage: z.enum(CONTENT_LANGUAGES),
      dayPictures: z.array(PreviewPicture.extend({ dayNumber: z.int() })),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.id);

    await assertFitContent(tx, member, tour.id);

    const { version, content, itineraryId, review } = await sourceOf(tx, input.id, input.version);
    const base = content.contentLanguage;
    const read = localized(content, content.translations, input.language);

    const itinerary = itineraryId ? await publishedItinerary(tx, input.id, itineraryId) : undefined;
    const plan = await programmeOf(tx, itinerary, base, input.language, true);

    return {
      version,
      language: input.language,
      contentLanguage: base,
      words: tour.kind === 'private' ? { ...read.words, name: fitTitle(tour.id) } : read.words,
      fallback: plan.fellBack ? [...read.fallback, 'itinerary' as const] : read.fallback,
      destinations: content.destinations,
      pictures: content.pictures.map((picture) => ({
        fileId: picture.fileId,
        url: urlOf(picture.fileId),
        role: picture.role,
        decorative: picture.decorative,
        ...wordsIn(picture, input.language, base),
      })),
      itineraryId,
      review,
      days: plan.days,
      itineraryLanguage: plan.fallbackLanguage,
      dayPictures: [
        ...plan.days.flatMap((day) =>
          day.imageIds.map((fileId) => ({
            dayNumber: day.dayNumber,
            fileId,
            alt: '',
            caption: '',
            decorative: true,
            role: 'day',
            url: urlOf(fileId),
          })),
        ),
        ...plan.pictures.map((picture) => ({
          ...picture,
          role: 'day',
          url: urlOf(picture.fileId),
        })),
      ],
    };
  });

export const publicationProcedures = { publishChanges, revisions, revisionState, preview };
