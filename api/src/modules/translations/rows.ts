import { and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { Tx } from '#/db/client.ts';
import { settings } from '#/db/schema/settings.ts';
import { type Translatable, translations } from '#/db/schema/translations.ts';

const { orgId: _orgId, createdAt: _createdAt, ...columns } = getTableColumns(translations);

export const translationColumns = columns;

export const Translation = createSelectSchema(translations).omit({
  orgId: true,
  createdAt: true,
});

/** The languages the organisation translates tours into; none until Settings names some. */
export const languagesOf = async (tx: Tx) =>
  (await tx.select({ languages: settings.languages }).from(settings))[0]?.languages ?? [];

type TranslationRow = typeof translations.$inferSelect;

/** A translated field replaces the default; an empty one keeps it. */
const word = (translated: string, text: string) => translated || text;
const words = (translated: string[], list: string[]) => (translated.length ? translated : list);

interface TourText {
  name: string;
  description: string;
  category: string;
  destination: string;
  tourType: string;
  difficulty: string;
  included: string[];
  excluded: string[];
}

interface DayText {
  title: string;
  description: string;
  location: string;
  activities: string[];
  accommodation: string;
  transport: string;
}

/** The tour as shown in a language: each translated field over its default. */
const translatedTour = <T extends TourText>(tour: T, row?: TranslationRow): T =>
  row
    ? {
        ...tour,
        name: word(row.name, tour.name),
        description: word(row.description, tour.description),
        category: word(row.category, tour.category),
        destination: word(row.destination, tour.destination),
        tourType: word(row.tourType, tour.tourType),
        difficulty: word(row.difficulty, tour.difficulty),
        included: words(row.included, tour.included),
        excluded: words(row.excluded, tour.excluded),
      }
    : tour;

const translatedDay = <T extends DayText>(day: T, row?: TranslationRow): T =>
  row
    ? {
        ...day,
        title: word(row.title, day.title),
        description: word(row.description, day.description),
        location: word(row.location, day.location),
        activities: words(row.activities, day.activities),
        accommodation: word(row.accommodation, day.accommodation),
        transport: word(row.transport, day.transport),
      }
    : day;

/**
 * The translations of these objects in `language`, by object id: none when no language is asked
 * for or the organisation doesn't translate into it, so the default text shows.
 */
const translationsFor = async (
  tx: Tx,
  language: string | undefined,
  objectType: Translatable,
  ids: string[],
) => {
  if (!language || !ids.length || !(await languagesOf(tx)).includes(language)) {
    return new Map<string, TranslationRow>();
  }

  const rows = await tx
    .select()
    .from(translations)
    .where(
      and(
        eq(translations.objectType, objectType),
        inArray(translations.objectId, ids),
        eq(translations.language, language),
      ),
    );

  return new Map(rows.map((row) => [row.objectId, row]));
};

/** Tours as shown in `language`: their own text where it has no translation. */
export const toursIn = async <T extends TourText & { id: string }>(
  tx: Tx,
  language: string | undefined,
  rows: T[],
) => {
  const found = await translationsFor(
    tx,
    language,
    'tour',
    rows.map((row) => row.id),
  );

  return rows.map((row) => translatedTour(row, found.get(row.id)));
};

/** Itinerary days as shown in `language`, like `toursIn`. */
export const daysIn = async <T extends DayText & { id: string }>(
  tx: Tx,
  language: string | undefined,
  rows: T[],
) => {
  const found = await translationsFor(
    tx,
    language,
    'itinerary_day',
    rows.map((row) => row.id),
  );

  return rows.map((row) => translatedDay(row, found.get(row.id)));
};

/** A tour or day removed takes its translations with it. */
export const dropTranslations = async (tx: Tx, objectType: Translatable, ids: string[]) => {
  if (!ids.length) return;

  await tx
    .delete(translations)
    .where(and(eq(translations.objectType, objectType), inArray(translations.objectId, ids)));
};

/** Gives each copy (`to`) the translations of its original (`from`). */
export const copyTranslations = async (
  tx: Tx,
  objectType: Translatable,
  copies: { from: string; to: string }[],
) => {
  if (!copies.length) return;

  const rows = await tx
    .select()
    .from(translations)
    .where(
      and(
        eq(translations.objectType, objectType),
        inArray(
          translations.objectId,
          copies.map((copy) => copy.from),
        ),
      ),
    );

  const copyOf = new Map(copies.map((copy) => [copy.from, copy.to]));

  const copied = rows.flatMap(({ id: _id, createdAt: _c, updatedAt: _u, objectId, ...row }) => {
    const to = copyOf.get(objectId);

    return to ? [{ ...row, objectId: to }] : [];
  });

  if (copied.length) await tx.insert(translations).values(copied);
};
