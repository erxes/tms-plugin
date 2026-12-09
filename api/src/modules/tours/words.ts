import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import type { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { tourTranslations } from '#/db/schema/content.ts';
import { itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { enquiries } from '#/db/schema/sales.ts';
import { PERMISSIONS } from '#/core.ts';
import { reads } from '#/orpc.ts';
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
 * The places and categories the organisation already uses, for pickers that offer them before a
 * new one is typed. Places come from its tours and its enquiries.
 */
const vocabulary = reads(PERMISSIONS.view)
  .route({
    summary:
      'The places and categories the organisation already uses in its tours and enquiries, for pickers',
  })
  .input(z.object({}).optional())
  .output(z.object({ destinations: z.array(z.string()), categories: z.array(z.string()) }))
  .handler(async ({ context: { tx } }) => {
    const places = await tx.execute<{ place: string }>(sql`
      select distinct trim(place) as place from (
        select unnest(${tours.destinations}) as place from ${tours}
        union all select unnest(${enquiries.destinations}) from ${enquiries}
      ) used where trim(place) <> '' order by 1 limit 500`);

    const categories = await tx
      .selectDistinct({ category: tours.category })
      .from(tours)
      .where(sql`${tours.category} <> ''`)
      .orderBy(tours.category)
      .limit(200);

    return {
      destinations: places.rows.map((row) => row.place),
      categories: categories.map((row) => row.category),
    };
  });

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

export const wordProcedures = { vocabulary };
