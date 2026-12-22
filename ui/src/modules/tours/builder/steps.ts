import type { Outputs, Tour } from '~/lib/api.ts';
import { LANGUAGE_NAMES, otherLanguage } from '@/tours/languages.ts';
import { untranslated } from '@/tours/pictures/Pictures.tsx';

export const STEPS = [
  'basics',
  'places',
  'content',
  'media',
  'itinerary',
  'pricing',
  'addons',
  'departures',
  'publish',
] as const;

export type Step = (typeof STEPS)[number];

export const STEP_NAMES: Record<Step, string> = {
  basics: 'Basic information',
  places: 'Destinations and classification',
  content: 'Description and content',
  media: 'Images and media',
  itinerary: 'Day-by-day itinerary',
  pricing: 'Pricing and policies',
  addons: 'Add-ons',
  departures: 'Departures',
  publish: 'Preview and publishing',
};

/** What each step is for, in a line under its name. */
export const STEP_HINTS: Record<Step, string> = {
  basics: 'Name, code, length and how it sells',
  places: 'Where it goes and what kind of tour it is',
  content: 'What travellers read about it',
  media: 'Cover, gallery and alt text',
  itinerary: 'Each day: places, meals, stay and transport',
  pricing: 'Prices by traveller, season and group, and policies',
  addons: 'Extras travellers can add to a booking',
  departures: 'Dates, seats and booking cutoffs',
  publish: 'Check what is missing, then publish',
};

type Check = Outputs['tours']['publishCheck'][number];

export type Picture = Outputs['media']['list'][number];

export type Translation = Outputs['tourContent']['listTranslations'][number];

export type RevisionState = Outputs['tours']['revisionState'];

export interface Facts {
  tour: Tour;
  checks: Check[];
  pictures: Picture[];
  translations: Translation[];
  /** The published version, and what staff changed since. */
  state: RevisionState;
  /** Whether the tour has a departure yet. */
  hasDeparture: boolean;
}

/** Each kind of change, named as the builder's fields are. */
export const CHANGE_NAMES: Record<RevisionState['changed'][number], string> = {
  name: 'Name',
  summary: 'Short description',
  description: 'Full description',
  highlights: 'Highlights',
  included: 'Included',
  excluded: 'Not included',
  importantInfo: 'Important information',
  terms: 'Terms and conditions',
  seoTitle: 'SEO title',
  seoDescription: 'SEO description',
  destinations: 'Destinations',
  category: 'Category',
  difficulty: 'Difficulty',
  contentLanguage: 'Content language',
  translations: 'Translation',
  pictures: 'Pictures',
  productImageIds: 'Tour images',
  itinerary: 'Itinerary',
};

/** What a step still lacks: what publishing needs, and what only makes the tour better. */
export interface Lacks {
  required: string[];
  recommended: string[];
}

const unmet = (checks: Check[], ...needs: Check['need'][]) =>
  checks.some((check) => needs.includes(check.need) && !check.met);

const when = (missing: boolean, name: string) => (missing ? [name] : []);

/**
 * Each step's gaps, by the same needs the API checks before publishing (`required`), and the
 * content a good tour page has besides (`recommended`). Nothing here blocks saving a draft.
 */
export const lacksOf = (
  step: Step,
  { tour, checks, pictures, translations, state, hasDeparture }: Facts,
): Lacks => {
  const translation = translations.find(
    (row) => row.language === otherLanguage(tour.contentLanguage),
  );

  switch (step) {
    case 'basics':
      return { required: when(unmet(checks, 'market'), 'Market'), recommended: [] };
    case 'places':
      return {
        required: [],
        recommended: [
          ...when(!tour.destinations.length, 'At least one destination'),
          ...when(!tour.category, 'Category'),
        ],
      };
    case 'content':
      return {
        required: when(unmet(checks, 'description'), 'Full description'),
        recommended: [
          ...when(!tour.summary, 'Short description'),
          ...when(!tour.highlights.length, 'Highlights'),
          ...when(!tour.included.length, 'Included services'),
          ...when(
            !translation || translation.missing.some((field) => field !== 'difficulty'),
            `${LANGUAGE_NAMES[otherLanguage(tour.contentLanguage)]} translation`,
          ),
        ],
      };
    case 'media':
      return {
        required: when(unmet(checks, 'pictureAlt'), 'Alt text on every picture'),
        recommended: [
          ...when(!pictures.some((picture) => picture.role === 'cover'), 'Cover image'),
          ...when(
            pictures.some((picture) => untranslated(picture, tour.contentLanguage)),
            `${LANGUAGE_NAMES[otherLanguage(tour.contentLanguage)]} picture words`,
          ),
        ],
      };
    case 'itinerary':
      return {
        required: when(unmet(checks, 'itinerary', 'itineraryDays'), 'A published itinerary'),
        recommended: [],
      };
    case 'pricing':
      return { required: when(unmet(checks, 'price'), 'A price'), recommended: [] };
    case 'addons':
      return { required: [], recommended: [] };
    case 'departures':
      return {
        required: [],
        recommended: when(
          tour.scheduling === 'scheduled' && !hasDeparture,
          'At least one departure',
        ),
      };
    case 'publish':
      return {
        required: when(
          tour.status !== 'published' && checks.some((check) => !check.met),
          'A complete checklist',
        ),
        recommended: when(state.changed.length > 0, 'Publish the changes'),
      };
  }
};

export type StepState = 'done' | 'partial' | 'todo';

export const stateOf = (lacks: Lacks): StepState => {
  if (lacks.required.length) return 'todo';

  return lacks.recommended.length ? 'partial' : 'done';
};
