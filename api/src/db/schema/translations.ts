import { sql } from 'drizzle-orm';
import { text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

export const TRANSLATABLE = ['tour', 'itinerary_day'] as const;

export type Translatable = (typeof TRANSLATABLE)[number];

const words = () => text().notNull().default('');

const list = () =>
  text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

/**
 * A tour or itinerary day in one of the organisation's other languages
 * (`tms_settings.languages`). Each column has the name of the field it
 * translates; a tour fills its own, a day its own. Empty means the default
 * text shows. No foreign key reaches two tables, so the tour and itinerary code
 * removes a day's rows with the day.
 */
export const translations = table(
  'translations',
  {
    ...base(),
    objectType: text({ enum: TRANSLATABLE }).notNull(),
    objectId: text().notNull(),
    language: text().notNull(),
    name: words(),
    title: words(),
    description: words(),
    category: words(),
    destination: words(),
    tourType: words(),
    difficulty: words(),
    location: words(),
    accommodation: words(),
    transport: words(),
    included: list(),
    excluded: list(),
    activities: list(),
  },
  (t) => [
    uniqueIndex('tms_translations_org_object_language_key').on(
      t.orgId,
      t.objectType,
      t.objectId,
      t.language,
    ),
  ],
);
