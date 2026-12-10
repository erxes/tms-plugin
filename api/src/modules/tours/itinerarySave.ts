import { randomUUID } from 'node:crypto';
import { and, eq, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { CONTENT_LANGUAGES, itineraries, itineraryDays } from '#/db/schema/catalog.ts';
import { itineraryDayMedia } from '#/db/schema/content.ts';
import { callsCore } from '#/orpc.ts';
import { conflict, Id, Text } from '../shared.ts';
import { copyTranslations, dropTranslations } from '../translations/rows.ts';
import { assertTranslatable } from './content.ts';
import { keptTranslations } from './dayWords.ts';
import { ItineraryDayInput } from './daySchema.ts';
import { checkImages } from './images.ts';
import { loadTour } from './tours.ts';
import { ContentToken } from './review.ts';
import {
  daysOf,
  daysToken,
  reviewedItinerary,
  ReviewedItinerary,
  reviewTokenOf,
  reviewTranslationsOf,
} from './itineraryReview.ts';
import { loadDraft, loadItinerary } from './itineraryRows.ts';
import { dayPicturesOf } from './dayMedia.ts';
import { GalleryInput, galleryFiles, writeGallery } from './itineraryGallery.ts';
import { unusedOf } from './pictures.ts';

// Older clients edit entries alone. The day-level gallery stays on the numbered days they keep.
const pruneDayPhotos = async (tx: Tx, id: string, days: { dayNumber: number }[]) => {
  const dropped = await tx
    .delete(itineraryDayMedia)
    .where(
      and(
        eq(itineraryDayMedia.itineraryId, id),
        notInArray(itineraryDayMedia.dayNumber, [0, ...days.map((day) => day.dayNumber)]),
      ),
    )
    .returning({ fileId: itineraryDayMedia.fileId });

  return unusedOf(
    tx,
    dropped.map((row) => row.fileId),
  );
};

/** Replaces a draft's days with these, in this order. */
export const saveDays = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      "Replace a draft itinerary's days, in the given order, with their images and times, and update the cover image and notes; a day sent with its id keeps its translations",
  })
  .input(
    z.object({
      id: Id,
      notes: Text.optional(),
      coverImageId: Id.nullable().optional(),
      daysToken: ContentToken.optional().describe('The saved day content the editor started from'),
      days: z.array(ItineraryDayInput).max(500),
      gallery: GalleryInput.optional(),
    }),
  )
  .output(ReviewedItinerary.extend({ released: z.array(z.string()) }))
  .handler(async ({ input, context: { member } }) => {
    const imageIds = input.days.flatMap((day) => day.imageIds);

    if (input.coverImageId) imageIds.push(input.coverImageId);
    await checkImages(member.orgId, imageIds);

    const files = input.gallery && (await galleryFiles(member.orgId, input.id, input.gallery));

    return withOrg(member.orgId, async (tx) => {
      const draft = await loadDraft(tx, input.id);
      const tour = await loadTour(tx, draft.tourId);
      const stored = await daysOf(tx, draft.id);

      if (input.daysToken && input.daysToken !== daysToken(draft, stored))
        throw conflict(
          'The saved itinerary changed. Copy your edits or discard them and reload before saving again.',
        );

      if (
        input.gallery &&
        input.gallery.reviewToken !==
          reviewTokenOf(
            daysToken(draft, stored),
            await dayPicturesOf(tx, draft.id),
            await reviewTranslationsOf(tx, draft),
          )
      )
        throw conflict('Saved days or photos changed. Copy your edits, then reload before saving.');

      const previous = new Map(stored.map((day) => [day.id, day]));
      const had = new Set(previous.keys());
      const kept = new Set<string>();

      const copies: { from: string; to: string }[] = [];

      const days = input.days.map(({ id, copiedFromId, ...day }, position) => {
        const keep = id !== undefined && had.has(id) && !kept.has(id);

        if (keep) kept.add(id);

        const translations = keptTranslations(
          day.translations ?? (keep ? previous.get(id)?.translations : undefined) ?? {},
        );

        for (const language of CONTENT_LANGUAGES) {
          if (translations[language]) assertTranslatable(tour, language);
        }

        const savedId = keep ? id : randomUUID();

        if (copiedFromId && input.gallery) {
          if (!had.has(copiedFromId) || keep)
            throw conflict('Duplicate entries from this saved draft');

          copies.push({ from: copiedFromId, to: savedId });
        }

        return {
          ...day,
          meetingPoint: day.meetingPoint ?? previous.get(savedId)?.meetingPoint,
          meetingTime:
            day.meetingTime === undefined ? previous.get(savedId)?.meetingTime : day.meetingTime,
          preparation: day.preparation ?? previous.get(savedId)?.preparation,
          safety: day.safety ?? previous.get(savedId)?.safety,
          optionalActivities: day.optionalActivities ?? previous.get(savedId)?.optionalActivities,
          translations,
          id: savedId,
          position,
          orgId: member.orgId,
          itineraryId: draft.id,
        };
      });

      await tx.delete(itineraryDays).where(eq(itineraryDays.itineraryId, draft.id));

      if (days.length) await tx.insert(itineraryDays).values(days);

      await copyTranslations(tx, 'itinerary_day', copies);
      await dropTranslations(
        tx,
        'itinerary_day',
        [...had].filter((id) => !kept.has(id)),
      );

      await tx
        .update(itineraries)
        .set({ notes: input.notes, coverImageId: input.coverImageId, updatedAt: new Date() })
        .where(eq(itineraries.id, draft.id));

      if (input.gallery && files) {
        await writeGallery(tx, member, draft.id, input.gallery.pictures, files, input.days);
      }

      const released = input.gallery ? [] : await pruneDayPhotos(tx, draft.id, input.days);

      return { ...(await reviewedItinerary(tx, await loadItinerary(tx, draft.id))), released };
    });
  });
