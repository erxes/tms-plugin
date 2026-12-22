import type { Outputs } from '~/lib/api.ts';
import { items, text } from '~/lib/form.ts';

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
    activities: items(form, `activities-${key}`),
    meals: items(form, `meals-${key}`),
    notes: field('notes'),
  };
};

/**
 * An itinerary's entry from the form. A saved entry keeps its translations on the server; a copy
 * brings the words of the entry it copies.
 */
export const itineraryEntryOf = (form: FormData, entry: Entry) => {
  const id = entry.day?.id === entry.key && !entry.key.startsWith('new-') ? entry.key : undefined;

  return {
    ...entryOf(form, entry),
    meetingPoint: text(form, `meetingPoint-${entry.key}`),
    meetingTime: text(form, `meetingTime-${entry.key}`) || null,
    preparation: text(form, `preparation-${entry.key}`),
    safety: text(form, `safety-${entry.key}`),
    optionalActivities: text(form, `optionalActivities-${entry.key}`),
    id,
    copiedFromId: entry.copiedFromId,
    translations: id ? undefined : entry.day?.translations,
  };
};

/** An entry the member left empty: it is not saved, and its day stays unwritten. */
export const blank = (entry: ReturnType<typeof itineraryEntryOf>) =>
  ![
    entry.title,
    entry.description,
    entry.location,
    entry.startTime,
    entry.endTime,
    entry.accommodation,
    entry.transport,
    entry.supplierId,
    entry.notes,
    entry.meetingPoint,
    entry.meetingTime,
    entry.preparation,
    entry.safety,
    entry.optionalActivities,
    ...entry.activities,
    ...entry.meals,
  ].some(Boolean);

/** The supplier picker's choice for none. */
export const NO_SUPPLIER = 'none';

/** Whether an entry's fields hold anything, read from the page as the member types. */
export const holdsWords = (box: Element) =>
  [...box.querySelectorAll('input, textarea')].some(
    (field) =>
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
      field.name !== '' &&
      field.value.trim() !== '' &&
      !(field.name.startsWith('supplierId-') && field.value === NO_SUPPLIER),
  );
