import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import type { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { tourTranslations } from '#/db/schema/content.ts';
import { itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { z } from 'zod';
import { conflict, say, Short } from '../shared.ts';

/** The languages by name, worded in the member's language by the UI. */
export const LANGUAGE_NAMES = { mn: 'Mongolian', en: 'English' } as const;

/** A tour's places, in order: each picked once. */
export const Places = z
  .array(Short.min(1))
  .max(20)
  .refine(
    (places) => new Set(places.map((place) => place.toLowerCase())).size === places.length,
    'each place once',
  );

/**
 * `destination` and `destinations` as one: the list when given, joined for lists, filters and
 * the v1 API; or the text alone, as older clients send it, split into the list.
 */
export const placesOf = (fields: { destination?: string; destinations?: string[] }) => {
  if (fields.destinations !== undefined) {
    return {
      destinations: fields.destinations,
      destination: fields.destinations.join(', ').slice(0, 200),
    };
  }

  if (fields.destination !== undefined) {
    return {
      destination: fields.destination,
      destinations: fields.destination
        .split(',')
        .map((place) => place.trim())
        .filter(Boolean),
    };
  }

  return {};
};

/**
 * A tour's own text becomes `language` only while no translation is in it, neither of its words
 * nor of its latest itinerary's days: switching would leave two texts for one language, and one
 * would be lost.
 */
export const assertUntranslated = async (
  tx: Tx,
  tourId: string,
  language: (typeof CONTENT_LANGUAGES)[number],
) => {
  const [translated] = await tx
    .select({ id: tourTranslations.id })
    .from(tourTranslations)
    .where(and(eq(tourTranslations.tourId, tourId), eq(tourTranslations.language, language)))
    .limit(1);

  if (translated) {
    throw conflict(
      'The tour has a {{language}} translation: remove it before writing the tour in {{language}}',
      { language: [say(LANGUAGE_NAMES[language])] },
    );
  }

  const latest = tx
    .select({ id: itineraries.id })
    .from(itineraries)
    .where(eq(itineraries.tourId, tourId))
    .orderBy(desc(itineraries.version))
    .limit(1);

  const [day] = await tx
    .select({ id: itineraryDays.id })
    .from(itineraryDays)
    .where(
      and(
        inArray(itineraryDays.itineraryId, latest),
        sql`${itineraryDays.translations} ? ${language}`,
      ),
    )
    .limit(1);

  if (day) {
    throw conflict(
      'The itinerary has {{language}} days: start a version without them before writing the tour in {{language}}',
      { language: [say(LANGUAGE_NAMES[language])] },
    );
  }
};

/**
 * Tours from before the list (migration 0025) get their places split from the joined text they
 * kept. One run does it; a tour given its list since is left alone.
 */
export const listPlaces = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .update(tours)
      .set({
        destinations: sql`array(select trim(part) from unnest(string_to_array(${tours.destination}, ',')) as part where trim(part) <> '')`,
      })
      .where(and(sql`${tours.destinations} = '{}'::text[]`, ne(tours.destination, ''))),
  );

/** A published translation stores only the words that readers may see. */
export const revisionTranslations = async (tx: Tx, id: string) => {
  const translations = await tx
    .select({
      language: tourTranslations.language,
      name: tourTranslations.name,
      difficulty: tourTranslations.difficulty,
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

  // Keep snapshots without translated difficulty identical to earlier publications.
  return translations.map(({ difficulty, ...words }) =>
    difficulty === null ? words : { ...words, difficulty },
  );
};
