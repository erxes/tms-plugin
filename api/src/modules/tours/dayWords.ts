import { z } from 'zod';
import {
  CONTENT_LANGUAGES,
  type DayTranslations as StoredTranslations,
  type ItineraryPublication,
  type DayWords as StoredWords,
} from '#/db/schema/catalog.ts';
import { Short, Tags, Text } from '../shared.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

const given = <T>(value: T | undefined): value is T =>
  value !== undefined && (Array.isArray(value) ? value.length > 0 : value !== '');

const pick = <T extends string | string[]>(own: T, translated: T | undefined): T =>
  given(translated) ? translated : own;

/** A day's words a translation may give, in the order editors show them. */
const DAY_WORDS = [
  'title',
  'description',
  'location',
  'activities',
  'accommodation',
  'transport',
  'meals',
  'meetingPoint',
  'preparation',
  'safety',
  'optionalActivities',
] as const;

/** A day's words in one language; each has the limit of the day's own field. */
export const DayWords = z.object({
  title: z.string().trim().max(200).optional(),
  description: Text.optional(),
  location: Short.optional(),
  activities: Tags.optional(),
  accommodation: Short.optional(),
  transport: Short.optional(),
  meals: Tags.optional(),
  meetingPoint: Short.optional(),
  preparation: Text.optional(),
  safety: Text.optional(),
  optionalActivities: Text.optional(),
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
const STANDARD_MEALS = new Set(['breakfast', 'lunch', 'dinner']);

type LocalizableDay = Required<StoredWords> & { id: string; translations: StoredTranslations };

/**
 * Days in `language`, without their translations: each word translated where the day has it, else
 * the tour's own. `fellBack` says a reader meets some of the tour's own words; a field the tour
 * leaves empty needs no translation.
 */
export const localizedDays = <Day extends LocalizableDay>(
  days: readonly Day[],
  contentLanguage: Language,
  language: string = contentLanguage,
  legacy: ItineraryPublication['translations'] = [],
) => {
  let fellBack = false;

  const word = <T extends string | string[]>(own: T, translated: T | undefined): T => {
    if (language !== contentLanguage && given(own) && !given(translated)) fellBack = true;

    return language === contentLanguage ? own : pick(own, translated);
  };

  const older = new Map(
    legacy
      .filter((entry) => entry.language === language)
      .map((entry) => [entry.dayId, entry.words]),
  );

  const shown = days.map((day) => {
    const { translations, ...rest } = day;
    const current = language === 'en' || language === 'mn' ? translations[language] : undefined;
    const prior = older.get(day.id);

    const words = {
      ...Object.fromEntries(
        DAY_WORDS.flatMap((field) => {
          const value = prior?.[field];

          return given(value) ? [[field, value]] : [];
        }),
      ),
      ...current,
    };

    return {
      ...rest,
      title: word(day.title, words?.title),
      description: word(day.description, words?.description),
      location: word(day.location, words?.location),
      activities: word(day.activities, words?.activities),
      accommodation: word(day.accommodation, words?.accommodation),
      transport: word(day.transport, words?.transport),
      meals:
        day.meals.every((meal) => STANDARD_MEALS.has(meal)) && !given(words?.meals)
          ? day.meals
          : word(day.meals, words?.meals),
      meetingPoint: word(day.meetingPoint, words?.meetingPoint),
      preparation: word(day.preparation, words?.preparation),
      safety: word(day.safety, words?.safety),
      optionalActivities: word(day.optionalActivities, words?.optionalActivities),
    };
  });

  return { days: shown, fellBack };
};
