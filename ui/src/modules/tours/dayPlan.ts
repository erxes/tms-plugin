import type { Outputs } from '~/lib/api.ts';
import { useState } from 'react';
import {
  type Day,
  type Entry,
  blank,
  entriesOf,
  moveEntry,
  newEntry,
  itineraryEntryOf,
} from './entries.ts';
import type { Picture } from './pictures/Pictures.tsx';
import { fileUrl } from './pictures/upload.tsx';

export type Template = Outputs['itineraryTemplates']['get'];

/** Words a picture already has. Nothing here edits them; saving the days keeps them. */
type PictureWords = Pick<
  Outputs['dayMedia']['list'][number],
  'altMn' | 'altEn' | 'captionMn' | 'captionEn' | 'decorative'
>;

type Version = { days: Day[]; pictures: (Picture & PictureWords & { dayNumber: number })[] };

export interface DraftPicture extends Picture, PictureWords {
  savedId?: string;
}

interface PlanDay {
  key: string;
  entries: Entry[];
  pictures: DraftPicture[];
}

export const newPicture = (fileId: string, name: string): DraftPicture => ({
  id: crypto.randomUUID(),
  fileId,
  name,
  url: fileUrl(fileId),
  altMn: '',
  altEn: '',
  captionMn: '',
  captionEn: '',
  decorative: false,
});

/** Every day of the tour, written or not, and any day saved past its end. */
const planOf = (source: Version | Template, durationDays: number): PlanDay[] => {
  // Template entries and photos are new to the tour. Only saved rows carry server IDs.
  const copied = 'durationDays' in source;

  const version: Version = copied
    ? {
        days: source.days.map((day, position) => ({
          ...day,
          id: newEntry(day.dayNumber).key,
          position,
        })),
        pictures: source.pictures.map((picture) => ({
          ...picture,
          id: crypto.randomUUID(),
          url: fileUrl(picture.fileId),
        })),
      }
    : source;

  const count = Math.max(
    ...version.days.map((day) => day.dayNumber),
    ...version.pictures.map((picture) => picture.dayNumber),
    durationDays,
  );

  const entries = entriesOf(version.days, count);

  return Array.from({ length: count }, (_, index) => {
    const dayNumber = index + 1;
    const items = entries.filter((entry) => entry.dayNumber === dayNumber);
    const saved = version.pictures.filter((picture) => picture.dayNumber === dayNumber);
    const modern = new Set(saved.map((picture) => picture.fileId));
    const older = [...new Set(items.flatMap((entry) => entry.day?.imageIds ?? []))];

    return {
      key: crypto.randomUUID(),
      entries: items,
      pictures: [
        ...saved.map((picture) => ({ ...picture, savedId: copied ? undefined : picture.id })),
        ...older.filter((id) => !modern.has(id)).map((id) => newPicture(id, '')),
      ],
    };
  });
};

const blankDay = (): PlanDay => ({
  key: crypto.randomUUID(),
  entries: [newEntry(1)],
  pictures: [],
});

const copyEntry = (form: FormData, entry: Entry): Entry => {
  const words = itineraryEntryOf(form, entry);
  const fresh = newEntry(entry.dayNumber);

  const day: Day = {
    ...words,
    id: fresh.key,
    position: 0,
    supplierId: null,
    supplierName: null,
    notes: '',
    translations: entry.day?.translations,
  };

  return { ...fresh, day, copiedFromId: words.copiedFromId ?? words.id };
};

export const useDayPlan = (
  version: Version | Template,
  durationDays: number,
  edited: () => void,
) => {
  const [days, setDays] = useState(() => planOf(version, durationDays));

  const change = (next: (current: PlanDay[]) => PlanDay[]) => {
    setDays(next);
    edited();
  };

  const alter = (key: string, update: (day: PlanDay) => PlanDay) =>
    change((current) => current.map((day) => (day.key === key ? update(day) : day)));

  const insert = (at: number, day: PlanDay) =>
    change((current) => (current.length < 365 ? current.toSpliced(at, 0, day) : current));

  return {
    days,
    /** Both answer with the new day's key, for the page to show it. */
    insert: (at: number) => {
      const day = blankDay();

      insert(at, day);

      return day.key;
    },
    duplicate: (index: number, form: FormData) => {
      const day = days[index];

      if (!day) return undefined;

      const copy = {
        key: crypto.randomUUID(),
        entries: day.entries.map((entry) => copyEntry(form, entry)),
        pictures: day.pictures.map((picture) => ({
          ...picture,
          id: crypto.randomUUID(),
          savedId: undefined,
        })),
      };

      insert(index + 1, copy);

      return copy.key;
    },
    move: (index: number, next: number) =>
      change((current) => {
        const day = current[index];

        if (!day || next < 0 || next >= current.length || next === index) return current;

        return current.toSpliced(index, 1).toSpliced(next, 0, day);
      }),
    remove: (index: number) =>
      change((current) => (current.length > 1 ? current.toSpliced(index, 1) : current)),
    addEntry: (key: string) =>
      alter(key, (day) => ({ ...day, entries: [...day.entries, newEntry(1)] })),
    removeEntry: (key: string, entryKey: string) =>
      alter(key, (day) => {
        const entries = day.entries.filter((entry) => entry.key !== entryKey);

        return { ...day, entries: entries.length ? entries : [newEntry(1)] };
      }),
    moveEntry: (key: string, entryKey: string, direction: -1 | 1) =>
      alter(key, (day) => ({
        ...day,
        entries: moveEntry(
          day.entries.map((entry) => ({ ...entry, dayNumber: 1 })),
          entryKey,
          direction,
        ),
      })),
    editPhotos: (key: string, update: (pictures: DraftPicture[]) => DraftPicture[]) =>
      alter(key, (day) => ({
        ...day,
        pictures: update(day.pictures),
      })),
  };
};

type DayPlan = ReturnType<typeof useDayPlan>;

export type { DayPlan, PlanDay };

export const itineraryOf = (form: FormData, plan: DayPlan) =>
  plan.days.flatMap((day, index) =>
    day.entries
      .map((entry) => itineraryEntryOf(form, { ...entry, dayNumber: index + 1 }))
      .filter((entry) => !blank(entry)),
  );

export const galleryOf = (plan: DayPlan) =>
  plan.days.flatMap((day, index) =>
    day.pictures.map(({ id: _key, savedId, name: _name, url: _url, role: _role, ...picture }) => ({
      ...picture,
      id: savedId,
      dayNumber: index + 1,
    })),
  );
