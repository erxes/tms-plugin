import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { CONTENT_LANGUAGES, itineraries, tours } from './catalog.ts';

/**
 * A tour's text in a language other than its own. A null field is not translated: readers get
 * the tour's own text for it, and are told so.
 */
export const tourTranslations = table(
  'tour_translations',
  {
    ...base(),
    tourId: text().notNull(),
    language: text({ enum: CONTENT_LANGUAGES }).notNull(),
    name: text(),
    difficulty: text(),
    summary: text(),
    description: text(),
    highlights: text().array(),
    included: text().array(),
    excluded: text().array(),
    importantInfo: text(),
    terms: text(),
    seoTitle: text(),
    seoDescription: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_tour_translations_org_tour_language_key').on(t.orgId, t.tourId, t.language),
    check('tms_tour_translations_language_check', sql`${t.language} in ('mn', 'en')`),
    foreignKey({
      name: 'tms_tour_translations_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
  ],
);

export const MEDIA_ROLES = ['cover', 'gallery'] as const;

/**
 * A picture: a file in core's file storage, by id, with its order and its words in each
 * language. Core keeps the bytes and checks who may open them. A decorative picture needs no
 * alt text; any other does, in the tour's language, before the tour is published.
 */
const picture = () => ({
  fileId: text().notNull(),
  position: integer().notNull().default(0),
  /** As core had it when added, for lists without asking core again. */
  name: text().notNull().default(''),
  contentType: text().notNull(),
  altMn: text().notNull().default(''),
  altEn: text().notNull().default(''),
  captionMn: text().notNull().default(''),
  captionEn: text().notNull().default(''),
  decorative: boolean().notNull().default(false),
  createdBy: text().notNull(),
});

/** A tour's own pictures: one cover and a gallery. */
export const tourMedia = table(
  'tour_media',
  {
    ...base(),
    tourId: text().notNull(),
    role: text({ enum: MEDIA_ROLES }).notNull().default('gallery'),
    ...picture(),
  },
  (t) => [
    uniqueIndex('tms_tour_media_org_tour_file_key').on(t.orgId, t.tourId, t.fileId),
    uniqueIndex('tms_tour_media_org_tour_cover_key')
      .on(t.orgId, t.tourId)
      .where(sql`${t.role} = 'cover'`),
    index('tms_tour_media_org_file_idx').on(t.orgId, t.fileId),
    check('tms_tour_media_role_check', sql`${t.role} in ('cover', 'gallery')`),
    foreignKey({
      name: 'tms_tour_media_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
  ],
);

/**
 * Pictures of one day of one itinerary version, by day number: saving a draft's days keeps them.
 * A published version's pictures never change, as its days never do.
 */
export const itineraryDayMedia = table(
  'itinerary_day_media',
  {
    ...base(),
    itineraryId: text().notNull(),
    dayNumber: integer().notNull(),
    ...picture(),
  },
  (t) => [
    uniqueIndex('tms_itinerary_day_media_org_day_file_key').on(
      t.orgId,
      t.itineraryId,
      t.dayNumber,
      t.fileId,
    ),
    index('tms_itinerary_day_media_org_file_idx').on(t.orgId, t.fileId),
    check('tms_itinerary_day_media_day_check', sql`${t.dayNumber} >= 1`),
    foreignKey({
      name: 'tms_itinerary_day_media_itinerary_fk',
      columns: [t.orgId, t.itineraryId],
      foreignColumns: [itineraries.orgId, itineraries.id],
    }).onDelete('cascade'),
  ],
);

/** A picture as a published revision keeps it: what the public reads, never changed after. */
export interface RevisionPicture {
  fileId: string;
  role: (typeof MEDIA_ROLES)[number];
  position: number;
  name: string;
  contentType: string;
  altMn: string;
  altEn: string;
  captionMn: string;
  captionEn: string;
  decorative: boolean;
}

/** A translation as a published revision keeps it: null fields fall back to the tour's own. */
export interface RevisionTranslation {
  language: (typeof CONTENT_LANGUAGES)[number];
  name: string | null;
  difficulty?: string | null;
  summary: string | null;
  description: string | null;
  highlights: string[] | null;
  included: string[] | null;
  excluded: string[] | null;
  importantInfo: string | null;
  terms: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
}

/** The tour's public-facing content when a revision was published. */
export interface RevisionContent {
  productImageIds?: string[];
  contentLanguage: (typeof CONTENT_LANGUAGES)[number];
  name: string;
  summary: string;
  description: string;
  highlights: string[];
  included: string[];
  excluded: string[];
  importantInfo: string;
  terms: string;
  seoTitle: string;
  seoDescription: string;
  destinations: string[];
  destination: string;
  category: string;
  difficulty: string;
  translations: RevisionTranslation[];
  pictures: RevisionPicture[];
}

/**
 * A published revision of a tour's public content: version 1, 2… Staff edit the tour; the public
 * reads its latest revision until the next is published. A revision never changes, so earlier
 * ones stay for reference. `itineraryId` is the itinerary version it shows.
 */
export const tourRevisions = table(
  'tour_revisions',
  {
    ...base(),
    tourId: text().notNull(),
    version: integer().notNull(),
    content: jsonb().$type<RevisionContent>().notNull(),
    itineraryId: text(),
    publishedBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_tour_revisions_org_tour_version_key').on(t.orgId, t.tourId, t.version),
    check('tms_tour_revisions_version_check', sql`${t.version} >= 1`),
    foreignKey({
      name: 'tms_tour_revisions_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }),
    foreignKey({
      name: 'tms_tour_revisions_itinerary_fk',
      columns: [t.orgId, t.itineraryId],
      foreignColumns: [itineraries.orgId, itineraries.id],
    }),
  ],
);
