import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { type ItineraryPublication, itineraryDays } from '#/db/schema/catalog.ts';
import { translations } from '#/db/schema/translations.ts';

type Words = ItineraryPublication['translations'];

/** Legacy translation rows live outside the protected itinerary days. Capture them at publication. */
export const readDayTranslations = async (tx: Tx, itineraryId: string): Promise<Words> => {
  const rows = await tx
    .select({
      dayId: translations.objectId,
      language: translations.language,
      title: translations.title,
      description: translations.description,
      location: translations.location,
      activities: translations.activities,
      accommodation: translations.accommodation,
      transport: translations.transport,
    })
    .from(translations)
    .innerJoin(itineraryDays, eq(itineraryDays.id, translations.objectId))
    .where(
      and(eq(translations.objectType, 'itinerary_day'), eq(itineraryDays.itineraryId, itineraryId)),
    )
    .orderBy(asc(translations.objectId), asc(translations.language));

  return rows.map(({ dayId, language, ...words }) => ({ dayId, language, words }));
};
