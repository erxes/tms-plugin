import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import {
  CONTENT_LANGUAGES,
  type DayTranslations as StoredTranslations,
  type DayWords as StoredWords,
} from '#/db/schema/catalog.ts';
import { tourMedia, tourTranslations } from '#/db/schema/content.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, Id, Name, say, Short, Tags, Text } from '../shared.ts';
import { announce } from './events.ts';
import { loadTour, type TourRow } from './tours.ts';
import { LANGUAGE_NAMES } from './words.ts';
import { keepPublished } from './revisions.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

/** The tour's words a translation may give, in the order editors show them. */
export const TRANSLATABLE = [
  'name',
  'summary',
  'description',
  'highlights',
  'included',
  'excluded',
  'importantInfo',
  'terms',
  'seoTitle',
  'seoDescription',
] as const;

type Translatable = (typeof TRANSLATABLE)[number];

const { orgId: _orgId, ...columns } = getTableColumns(tourTranslations);

export const Translation = createSelectSchema(tourTranslations).omit({ orgId: true });

type TranslationRow = z.infer<typeof Translation>;

/**
 * A translation's words. Null leaves a field untranslated, so readers get the tour's own; an
 * empty text or list is saved as null too, never as a blank that hides the tour's own words.
 */
const Words = z.object({
  name: Name.nullable(),
  summary: z.string().trim().max(500).nullable(),
  description: Text.nullable(),
  highlights: Tags.nullable(),
  included: Tags.nullable(),
  excluded: Tags.nullable(),
  importantInfo: Text.nullable(),
  terms: Text.nullable(),
  seoTitle: z.string().trim().max(70).nullable(),
  seoDescription: z.string().trim().max(160).nullable(),
});

type Words = z.infer<typeof Words>;

const given = <T>(value: T | null | undefined): value is T =>
  value !== null && value !== undefined && (Array.isArray(value) ? value.length > 0 : value !== '');

const stored = (words: Partial<Words>) =>
  Object.fromEntries(
    TRANSLATABLE.flatMap((field) =>
      field in words ? [[field, given(words[field]) ? words[field] : null]] : [],
    ),
  );

export const translationsOf = (tx: Tx, tourId: string) =>
  tx.select(columns).from(tourTranslations).where(eq(tourTranslations.tourId, tourId));

/** The translated value when there is one, else the tour's own. */
const pick = <T extends string | string[]>(own: T, translated: T | null | undefined): T =>
  translated !== null && translated !== undefined && given(translated) ? translated : own;

/** What a translation still lacks: the fields readers get in the tour's own language. */
export const missingOf = (translation: Pick<TranslationRow, Translatable> | undefined) =>
  TRANSLATABLE.filter((field) => !given(translation?.[field]));

/**
 * The tour's words in `language`: its own when that is its language, else each translated field,
 * falling back to its own for every one not translated. `fallback` names those, so a reader can
 * say the text is in the tour's language.
 */
export const localized = (
  tour: Pick<TourRow, Translatable | 'contentLanguage'>,
  translations: readonly Pick<TranslationRow, Translatable | 'language'>[],
  language: Language = tour.contentLanguage,
) => {
  const translation =
    language === tour.contentLanguage
      ? undefined
      : translations.find((row) => row.language === language);

  const words = {
    name: pick(tour.name, translation?.name),
    summary: pick(tour.summary, translation?.summary),
    description: pick(tour.description, translation?.description),
    highlights: pick(tour.highlights, translation?.highlights),
    included: pick(tour.included, translation?.included),
    excluded: pick(tour.excluded, translation?.excluded),
    importantInfo: pick(tour.importantInfo, translation?.importantInfo),
    terms: pick(tour.terms, translation?.terms),
    seoTitle: pick(tour.seoTitle, translation?.seoTitle),
    seoDescription: pick(tour.seoDescription, translation?.seoDescription),
  };

  return {
    language,
    words,
    fallback: language === tour.contentLanguage ? [] : missingOf(translation),
  };
};

/** What a reader may get in the tour's own language: a translatable field, or the day-by-day plan. */
export const FALLBACK_FIELDS = [...TRANSLATABLE, 'itinerary'] as const;

/** A day's words a translation may give, in the order editors show them. */
export const DAY_WORDS = [
  'title',
  'description',
  'location',
  'activities',
  'accommodation',
  'transport',
] as const;

/** A day's words in one language; each has the limit of the day's own field. */
export const DayWords = z.object({
  title: z.string().trim().max(200).optional(),
  description: Text.optional(),
  location: Short.optional(),
  activities: Tags.optional(),
  accommodation: Short.optional(),
  transport: Short.optional(),
}) satisfies z.ZodType<StoredWords>;

/** A day's translations by language; the tour's own language never has one. */
export const DayTranslations = z.object({
  mn: DayWords.optional(),
  en: DayWords.optional(),
}) satisfies z.ZodType<StoredTranslations>;

/**
 * Translations as stored: only the words given. An empty text or list is left out, so readers get
 * the tour's own field rather than a blank, and a language with no words is left out too.
 */
export const keptTranslations = (translations: StoredTranslations): StoredTranslations =>
  Object.fromEntries(
    CONTENT_LANGUAGES.flatMap((language) => {
      const words = Object.fromEntries(
        DAY_WORDS.flatMap((field) => {
          const value = translations[language]?.[field];

          return given(value) ? [[field, value]] : [];
        }),
      );

      return Object.keys(words).length ? [[language, words]] : [];
    }),
  );

/** A day as readers may get it: its own words and its translations. */
type LocalizableDay = Required<StoredWords> & { translations: StoredTranslations };

/**
 * Days in `language`, without their translations: each word translated where the day has it, else
 * the tour's own. `fellBack` says a reader meets some of the tour's own words; a field the tour
 * leaves empty needs no translation.
 */
export const localizedDays = <Day extends LocalizableDay>(
  days: readonly Day[],
  contentLanguage: Language,
  language: Language = contentLanguage,
) => {
  let fellBack = false;

  const word = <T extends string | string[]>(own: T, translated: T | undefined): T => {
    if (language !== contentLanguage && given(own) && !given(translated)) fellBack = true;

    return language === contentLanguage ? own : pick(own, translated);
  };

  const shown = days.map((day) => {
    const { translations, ...rest } = day;
    const words = translations[language];

    return {
      ...rest,
      title: word(day.title, words?.title),
      description: word(day.description, words?.description),
      location: word(day.location, words?.location),
      activities: word(day.activities, words?.activities),
      accommodation: word(day.accommodation, words?.accommodation),
      transport: word(day.transport, words?.transport),
    };
  });

  return { days: shown, fellBack };
};

/** A tour's words as readers get them, in one language. */
export const LocalWords = z.object({
  name: z.string(),
  summary: z.string(),
  description: z.string(),
  highlights: z.array(z.string()),
  included: z.array(z.string()),
  excluded: z.array(z.string()),
  importantInfo: z.string(),
  terms: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
});

/**
 * A copied tour's translations and pictures, as the source has them. The pictures point at the
 * same core files: taking one off either tour leaves the file for the other.
 */
export const copyContent = async (tx: Tx, member: PluginMember, fromId: string, toId: string) => {
  const translations = await translationsOf(tx, fromId);

  if (translations.length) {
    await tx.insert(tourTranslations).values(
      translations.map(({ id: _id, createdAt: _at, updatedAt: _changed, ...row }) => ({
        ...row,
        orgId: member.orgId,
        tourId: toId,
        createdBy: member.userId,
      })),
    );
  }

  const pictures = await tx.select().from(tourMedia).where(eq(tourMedia.tourId, fromId));

  if (pictures.length) {
    await tx.insert(tourMedia).values(
      pictures.map(({ id: _id, createdAt: _at, updatedAt: _changed, ...row }) => ({
        ...row,
        tourId: toId,
        createdBy: member.userId,
      })),
    );
  }
};

const list = reads(PERMISSIONS.view)
  .route({
    summary: "A tour's translations: its words in each language besides its own",
  })
  .input(z.object({ tourId: Id }))
  .output(z.array(Translation.extend({ missing: z.array(z.enum(TRANSLATABLE)) })))
  .handler(async ({ input, context: { tx } }) =>
    (await translationsOf(tx, input.tourId)).map((row) => ({ ...row, missing: missingOf(row) })),
  );

export const assertTranslatable = (tour: Pick<TourRow, 'contentLanguage'>, language: Language) => {
  if (language === tour.contentLanguage) {
    throw conflict('The tour is written in {{language}}: change its own text instead', {
      language: [say(LANGUAGE_NAMES[language])],
    });
  }
};

/** Saves the words given in one language; a field left out keeps what it had. */
const save = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Save a tour's words in one language besides its own; a field left out keeps what it had",
  })
  .input(Words.partial().extend({ tourId: Id, language: z.enum(CONTENT_LANGUAGES) }))
  .output(Translation.extend({ missing: z.array(z.enum(TRANSLATABLE)) }))
  .handler(async ({ input: { tourId, language, ...words }, context: { tx, member } }) => {
    const tour = await loadTour(tx, tourId);

    assertTranslatable(tour, language);
    await keepPublished(tx, member.orgId, tourId);

    const changes = stored(words);

    const [saved] = await tx
      .insert(tourTranslations)
      .values({ orgId: member.orgId, tourId, language, createdBy: member.userId, ...changes })
      .onConflictDoUpdate({
        target: [tourTranslations.orgId, tourTranslations.tourId, tourTranslations.language],
        set: { ...changes, updatedAt: new Date() },
      })
      .returning(columns);

    const row = Translation.parse(saved);

    await announce(
      tx,
      member,
      'tms.tour.updated',
      tour,
      Object.keys(changes).map((field) => `${language} ${field}`),
    );

    return { ...row, missing: missingOf(row) };
  });

const remove = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Remove a tour's translation into one language; readers get the tour's own words",
  })
  .input(z.object({ tourId: Id, language: z.enum(CONTENT_LANGUAGES) }))
  .output(z.object({ tourId: z.string(), language: z.enum(CONTENT_LANGUAGES) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.tourId);

    await keepPublished(tx, member.orgId, input.tourId);
    await tx
      .delete(tourTranslations)
      .where(
        and(
          eq(tourTranslations.tourId, input.tourId),
          eq(tourTranslations.language, input.language),
        ),
      );
    await announce(tx, member, 'tms.tour.updated', tour, [`${input.language} translation`]);

    return input;
  });

export const tourContentProcedures = {
  listTranslations: list,
  saveTranslation: save,
  removeTranslation: remove,
};
