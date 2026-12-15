import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { itineraries, itineraryDays } from '#/db/schema/catalog.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id, say, Text } from '../shared.ts';
import { copyTranslations, dropTranslations } from '../translations/rows.ts';
import { keepPublished } from './revisions.ts';
import { unusedOf } from './pictures.ts';
import { copyDayPictures, dayPicturesOf } from './dayMedia.ts';
import { loadTour } from './tours.ts';
import { assertFitContent } from './private-content.ts';
import { ContentToken } from './review.ts';
import {
  daysOf,
  daysToken,
  Itinerary,
  reviewedItinerary,
  ReviewedItinerary,
  reviewTokenOf,
  reviewTranslationsOf,
} from './itineraryReview.ts';

import { columns, loadDraft, loadItinerary, lockItinerary } from './itineraryRows.ts';
import { saveDays } from './itinerarySave.ts';
import { saveTranslations } from './itineraryTranslations.ts';

export { daysOf } from './itineraryReview.ts';

/** The latest published itinerary of the tour, or the given one if it is the tour's and published. */
export const publishedItinerary = async (tx: Tx, tourId: string, itineraryId?: string | null) => {
  const [itinerary] = await tx
    .select({
      id: itineraries.id,
      coverImageId: itineraries.coverImageId,
      publication: itineraries.publication,
    })
    .from(itineraries)
    .where(
      and(
        eq(itineraries.tourId, tourId),
        eq(itineraries.status, 'published'),
        itineraryId ? eq(itineraries.id, itineraryId) : undefined,
      ),
    )
    .orderBy(desc(itineraries.version))
    .limit(1);

  if (itineraryId && !itinerary) throw conflict('Pick a published itinerary of this tour');

  return itinerary;
};

/** Copies the days of one version into another, each with its translations. */
export const copyDays = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const copies = (await daysOf(tx, from)).map((day) => ({
    ...day,
    from: day.id,
    id: randomUUID(),
  }));

  if (copies.length) {
    await tx
      .insert(itineraryDays)
      .values(
        copies.map(({ from: _from, ...day }) => ({ ...day, orgId: member.orgId, itineraryId: to })),
      );
  }

  await copyTranslations(
    tx,
    'itinerary_day',
    copies.map((copy) => ({ from: copy.from, to: copy.id })),
  );
  await copyDayPictures(tx, member, from, to);
};

const list = reads(PERMISSIONS.view)
  .route({ summary: "List a tour's itinerary versions, newest first, each with its day count" })
  .input(z.object({ tourId: Id }))
  .output(z.array(Itinerary.extend({ dayCount: z.int() })))
  .handler(async ({ input, context: { tx, member } }) => {
    await assertFitContent(tx, member, input.tourId);

    return tx
      .select({ ...columns, dayCount: count(itineraryDays.id) })
      .from(itineraries)
      .leftJoin(itineraryDays, eq(itineraryDays.itineraryId, itineraries.id))
      .where(eq(itineraries.tourId, input.tourId))
      .groupBy(itineraries.id)
      .orderBy(desc(itineraries.version));
  });

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one itinerary with its days in order, each with its supplier name' })
  .input(z.object({ id: Id }))
  .output(ReviewedItinerary)
  .handler(async ({ input, context: { tx, member } }) => {
    const itinerary = await loadItinerary(tx, input.id);

    await assertFitContent(tx, member, itinerary.tourId);

    return reviewedItinerary(tx, itinerary);
  });

/** The next version as a draft, starting from the latest version's days. */
const createDraft = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Start a tour's next itinerary version as a draft, copying the latest version's days; one draft at a time",
  })
  .input(z.object({ tourId: Id, notes: Text.default('') }))
  .output(Itinerary)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadTour(tx, input.tourId);

    const [open] = await tx
      .select({ id: itineraries.id })
      .from(itineraries)
      .where(and(eq(itineraries.tourId, input.tourId), eq(itineraries.status, 'draft')));

    if (open)
      throw conflict('This tour already has a draft itinerary', {}, { itineraryId: open.id });

    const [latest] = await tx
      .select({
        id: itineraries.id,
        version: itineraries.version,
        coverImageId: itineraries.coverImageId,
      })
      .from(itineraries)
      .where(eq(itineraries.tourId, input.tourId))
      .orderBy(desc(itineraries.version))
      .limit(1);

    const [draft] = await tx
      .insert(itineraries)
      .values({
        orgId: member.orgId,
        tourId: input.tourId,
        version: (latest?.version ?? 0) + 1,
        notes: input.notes,
        coverImageId: latest?.coverImageId,
      })
      .returning(columns);

    const saved = found(draft, 'The itinerary was not saved');

    if (latest) await copyDays(tx, member, latest.id, saved.id);

    return saved;
  });

/** Every day of the tour has a plan, and no plan falls after the last day. */
export const checkDays = (days: { dayNumber: number }[], durationDays: number) => {
  const numbers = new Set(days.map((day) => day.dayNumber));

  const missing = Array.from({ length: durationDays }, (_, index) => index + 1).filter(
    (day) => !numbers.has(day),
  );

  const beyond = [...numbers].filter((day) => day > durationDays);

  if (missing.length || beyond.length) {
    throw conflict(
      'The itinerary must cover days 1 to {{days}}: {{problems}}',
      {
        days: durationDays,
        problems: [
          ...(missing.length ? [say('days missing: {{days}}', { days: missing.join(', ') })] : []),
          ...(beyond.length
            ? [say('days past the end: {{days}}', { days: beyond.join(', ') })]
            : []),
        ],
      },
      { missing, beyond },
    );
  }
};

const publish = writes(PERMISSIONS.tourPublish)
  .route({
    summary:
      'Publish a draft itinerary once it covers every day of the tour and none past its last day',
  })
  .input(
    z.object({
      id: Id,
      reviewToken: ContentToken.optional().describe(
        'The saved days and pictures reviewed for publication',
      ),
    }),
  )
  .output(Itinerary)
  .handler(async ({ input, context: { tx, member } }) => {
    const draft = await lockItinerary(tx, input.id);
    const days = await daysOf(tx, draft.id);
    const translations = await reviewTranslationsOf(tx, draft);

    if (
      input.reviewToken &&
      input.reviewToken !==
        reviewTokenOf(daysToken(draft, days), await dayPicturesOf(tx, draft.id), translations)
    )
      throw conflict(
        'The itinerary changed after review. Reload and review the saved version before publishing.',
      );

    // The same version can be acknowledged again after its response was lost.
    if (draft.status === 'published') return draft;

    // Lock the tour before checking duration, and keep the previous public version pinned.
    await keepPublished(tx, member.orgId, draft.tourId);
    const tour = await loadTour(tx, draft.tourId);

    checkDays(days, tour.durationDays);

    const [published] = await tx
      .update(itineraries)
      .set({
        status: 'published',
        publishedAt: new Date(),
        publication: { contentLanguage: tour.contentLanguage, translations },
      })
      .where(eq(itineraries.id, draft.id))
      .returning(columns);

    return found(published, 'No such itinerary');
  });

/**
 * Deletes a draft with its days and pictures. `released` names the files nothing shows any more,
 * which the member's UI may delete from core.
 */
const removeDraft = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      'Delete a draft itinerary, its days and their translations; a published one never changes',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string(), released: z.array(z.string()) }))
  .handler(async ({ input, context: { tx } }) => {
    const draft = await loadDraft(tx, input.id);
    const files = (await dayPicturesOf(tx, draft.id)).map((picture) => picture.fileId);

    await dropTranslations(
      tx,
      'itinerary_day',
      (await daysOf(tx, draft.id)).map((day) => day.id),
    );
    await tx.delete(itineraries).where(eq(itineraries.id, draft.id));

    return { id: draft.id, released: await unusedOf(tx, files) };
  });

export const itineraryProcedures = {
  list,
  get,
  createDraft,
  saveDays,
  saveTranslations,
  publish,
  removeDraft,
};
