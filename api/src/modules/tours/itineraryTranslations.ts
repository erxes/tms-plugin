import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { CONTENT_LANGUAGES, itineraries, itineraryDays } from '#/db/schema/catalog.ts';
import { inOrder } from '#/lib/sequence.ts';
import { writes } from '#/orpc.ts';
import { conflict, Id } from '../shared.ts';
import { assertTranslatable } from './content.ts';
import { DayWords, keptTranslations } from './dayWords.ts';
import { daysOf, daysToken, reviewedItinerary, ReviewedItinerary } from './itineraryReview.ts';
import { loadDraft, loadItinerary } from './itineraryRows.ts';
import { ContentToken } from './review.ts';
import { loadTour } from './tours.ts';

/**
 * A draft's day words in the tour's other language, all at once. Every other field of each day,
 * and its words in other languages, stay as saved.
 */
export const saveTranslations = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Set a draft itinerary's day words in the tour's other language; each day's own fields stay as saved",
  })
  .input(
    z.object({
      id: Id,
      language: z.enum(CONTENT_LANGUAGES),
      daysToken: ContentToken.optional().describe('The saved day content the editor started from'),
      days: z.array(z.object({ id: Id, words: DayWords })).max(500),
    }),
  )
  .output(ReviewedItinerary)
  .handler(async ({ input, context: { tx } }) => {
    const draft = await loadDraft(tx, input.id);

    assertTranslatable(await loadTour(tx, draft.tourId), input.language);

    const stored = await daysOf(tx, draft.id);
    const saved = new Map(stored.map((day) => [day.id, day]));

    if (
      (input.daysToken && input.daysToken !== daysToken(draft, stored)) ||
      input.days.some((day) => !saved.has(day.id))
    )
      throw conflict(
        'The saved itinerary changed. Copy your edits or discard them and reload before saving again.',
      );

    await inOrder(input.days, async ({ id, words }) => {
      const translations = keptTranslations({
        ...saved.get(id)?.translations,
        [input.language]: words,
      });

      await tx.update(itineraryDays).set({ translations }).where(eq(itineraryDays.id, id));
    });
    await tx.update(itineraries).set({ updatedAt: new Date() }).where(eq(itineraries.id, draft.id));

    return reviewedItinerary(tx, await loadItinerary(tx, draft.id));
  });
