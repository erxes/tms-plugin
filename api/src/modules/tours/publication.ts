import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { tourRevisions } from '#/db/schema/content.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id } from '../shared.ts';
import { FALLBACK_FIELDS, LocalWords, localized, localizedDays } from './content.ts';
import { dayPicturesOf } from './dayMedia.ts';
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
import { daysOf } from './itineraries.ts';
import { PublicDay } from './daySchema.ts';
import { loadTour } from './tours.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

/**
 * Publishes the changes staff made to a published tour: its content as it is now becomes a new
 * revision, which the public reads from this transaction on.
 */
const publishChanges = writes(PERMISSIONS.tourPublish)
  .route({
    summary:
      "Publish a published tour's saved changes: its content now becomes a new revision the public reads",
  })
  .input(z.object({ id: Id }))
  .output(Revision.omit({ content: true }))
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.id);

    if (tour.status !== 'published' || tour.kind !== 'product') {
      throw conflict('Only a published catalogue tour has changes to publish: publish the tour');
    }

    await assertPublishable(tx, tour);

    const { content: _content, ...revision } = await publishRevision(tx, member, tour.id);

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

    return { version: null, content: now.snapshot, itineraryId: now.itineraryId };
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

  return { version, content: revision.content, itineraryId: revision.itineraryId };
};

const dayPictures = async (
  tx: Tx,
  itineraryId: string | null,
  language: Language,
  base: Language,
) =>
  itineraryId
    ? (await dayPicturesOf(tx, itineraryId)).map((picture) => ({
        dayNumber: picture.dayNumber,
        fileId: picture.fileId,
        url: picture.url,
        role: 'day',
        decorative: picture.decorative,
        ...wordsIn(picture, language, base),
      }))
    : [];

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
      days: z.array(PublicDay),
      dayPictures: z.array(PreviewPicture.extend({ dayNumber: z.int() })),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const { version, content, itineraryId } = await sourceOf(tx, input.id, input.version);
    const base = content.contentLanguage;
    const read = localized(content, content.translations, input.language);

    const days = localizedDays(
      itineraryId ? await daysOf(tx, itineraryId) : [],
      base,
      input.language,
    );

    return {
      version,
      language: input.language,
      contentLanguage: base,
      words: read.words,
      fallback: days.fellBack ? [...read.fallback, 'itinerary' as const] : read.fallback,
      destinations: content.destinations,
      pictures: content.pictures.map((picture) => ({
        fileId: picture.fileId,
        url: urlOf(picture.fileId),
        role: picture.role,
        decorative: picture.decorative,
        ...wordsIn(picture, input.language, base),
      })),
      itineraryId,
      days: days.days,
      dayPictures: await dayPictures(tx, itineraryId, input.language, base),
    };
  });

export const publicationProcedures = { publishChanges, revisions, revisionState, preview };
