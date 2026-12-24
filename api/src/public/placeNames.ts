import { inArray, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import type { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import type { PlaceTable } from '#/db/schema/places.ts';
import { namedIn } from '#/modules/translations/names.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

/** The organisation's own records of these destinations or categories, by name in lower case. */
export const placesNamed = async (tx: Tx, table: PlaceTable, names: string[]) => {
  const wanted = [...new Set(names.filter(Boolean).map((name) => name.toLowerCase()))];

  const rows = wanted.length
    ? await tx
        .select({
          id: table.id,
          channelId: table.channelId,
          name: table.name,
          description: table.description,
          imageId: table.imageId,
          translations: table.translations,
        })
        .from(table)
        .where(inArray(sql`lower(${table.name})`, wanted))
    : [];

  return new Map(rows.map((row) => [row.name.toLowerCase(), row]));
};

type Places = Awaited<ReturnType<typeof placesNamed>>;

/** A name tours hold, as a reader of `language` sees it; one no record translates stays as it is. */
export const placeIn = (places: Places, name: string, language: Language | undefined) => {
  const place = places.get(name.toLowerCase());

  // The published name can differ in case from the record's: only a translation replaces it.
  return (place && namedIn({ ...place, name }, language).name) ?? name;
};
