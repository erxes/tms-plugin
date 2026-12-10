import type { Outputs } from '~/lib/api.ts';
import { itemsOf, text } from '~/lib/form.ts';
import type { Language } from './languages.ts';

type Saved = Outputs['itineraries']['get']['days'][number];

/** A saved entry: an itinerary's carries its translations, a quotation's has none. */
type ItineraryOnly =
  | 'translations'
  | 'imageIds'
  | 'meetingPoint'
  | 'meetingTime'
  | 'preparation'
  | 'safety'
  | 'optionalActivities';

export type Day = Omit<Saved, ItineraryOnly> & Partial<Pick<Saved, ItineraryOnly>>;

/** One plan entry on the page: a saved row, or one the member added, named by `key`. */
export interface Entry {
  key: string;
  dayNumber: number;
  day?: Day;
  copiedFromId?: string;
}

let added = 0;

/** A new, empty entry on `dayNumber`. */
export const newEntry = (dayNumber: number): Entry => {
  added += 1;

  return { key: `new-${added}`, dayNumber };
};

/** The saved entries, plus an empty one for each day of the tour that has none. */
export const entriesOf = (days: Day[], durationDays: number): Entry[] => [
  ...days.map((day) => ({ key: day.id, dayNumber: day.dayNumber, day })),
  ...Array.from({ length: durationDays }, (_, index) => index + 1)
    .filter((dayNumber) => !days.some((day) => day.dayNumber === dayNumber))
    .map(newEntry),
];

/** The entries with `key` one place earlier (-1) or later (1) within its day; unchanged at an end. */
export const moveEntry = (entries: Entry[], key: string, by: -1 | 1) => {
  const entry = entries.find((each) => each.key === key);
  const day = entries.filter((each) => each.dayNumber === entry?.dayNumber);
  const swap = day[day.findIndex((each) => each.key === key) + by];

  if (!entry || !swap) return entries;

  return entries.map((each) => {
    if (each.key === entry.key) return swap;

    return each.key === swap.key ? entry : each;
  });
};

/** An entry's own words from the form, as the API takes them. */
export const entryOf = (form: FormData, { key, dayNumber }: Entry) => {
  const field = (name: string) => text(form, `${name}-${key}`);

  return {
    dayNumber,
    title: field('title'),
    description: field('description'),
    location: field('location'),
    startTime: field('startTime') || null,
    endTime: field('endTime') || null,
    accommodation: field('accommodation'),
    transport: field('transport'),
    supplierId: field('supplierId') === NO_SUPPLIER ? null : field('supplierId') || null,
    activities: itemsOf(field('activities')),
    meals: itemsOf(field('meals')),
    notes: field('notes'),
  };
};

/** An itinerary's entry: its own words, and its words in the tour's other language. */
export const translatedEntryOf = (form: FormData, entry: Entry, language: Language) => {
  const field = (name: string) => text(form, `${language}-${name}-${entry.key}`);

  const words = {
    title: field('title'),
    description: field('description'),
    location: field('location'),
    activities: itemsOf(field('activities')),
    accommodation: field('accommodation'),
    transport: field('transport'),
    meals: itemsOf(field('meals')),
    meetingPoint: field('meetingPoint'),
    preparation: field('preparation'),
    safety: field('safety'),
    optionalActivities: field('optionalActivities'),
  };

  return {
    ...entryOf(form, entry),
    meetingPoint: text(form, `meetingPoint-${entry.key}`),
    meetingTime: text(form, `meetingTime-${entry.key}`) || null,
    preparation: text(form, `preparation-${entry.key}`),
    safety: text(form, `safety-${entry.key}`),
    optionalActivities: text(form, `optionalActivities-${entry.key}`),
    id: entry.day?.id === entry.key && !entry.key.startsWith('new-') ? entry.key : undefined,
    copiedFromId: entry.copiedFromId,
    translations: language === 'en' ? { en: words } : { mn: words },
  };
};

/** The supplier picker's choice for none. */
export const NO_SUPPLIER = 'none';
