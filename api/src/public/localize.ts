import { getTableColumns, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { CONTENT_LANGUAGES, tours } from '#/db/schema/catalog.ts';
import { destinations, tourCategories } from '#/db/schema/places.ts';
import { MEDIA_ROLES, type RevisionContent, tourTranslations } from '#/db/schema/content.ts';
import { FALLBACK_FIELDS, localized } from '#/modules/tours/content.ts';
import { wordsIn } from '#/modules/tours/pictures.ts';
import { latestRevisions } from '#/modules/tours/revisions.ts';
import type { TourRow } from '#/modules/tours/tours.ts';
import { imageUrl } from './images.ts';
import { placeIn, placesNamed } from './placeNames.ts';

const { orgId: _orgId, createdBy: _createdBy, ...ownColumns } = getTableColumns(tours);

/** A tour's columns the portal reads: never its organisation or who made it. */
export const tourColumns = ownColumns;

/** `?language=en`: the tour's words in that language, falling back to its own field by field. */
export const LanguageQuery = z.object({
  language: z
    .enum(CONTENT_LANGUAGES)
    .optional()
    .meta({ description: "The language to read the tour's words in; left out, the tour's own" }),
});

export const Localized = z.object({
  /** The language the words were asked in, or the tour's own. */
  language: z.enum(CONTENT_LANGUAGES),
  /**
   * What is not translated into `language`, so it is in the tour's own: its fields, and on a
   * tour's own page `itinerary` when any of its days' words are.
   */
  fallback: z.array(z.enum(FALLBACK_FIELDS)),
});

/** A published picture: its address, and its words in the language asked, else the tour's own. */
export const PublicPicture = z.object({
  url: z.string(),
  role: z.enum(MEDIA_ROLES),
  /** Empty for a decorative picture. */
  alt: z.string(),
  caption: z.string(),
});

type Live = { legacyProductImageIds: string[] | null } & Pick<TourRow, 'id' | 'contentLanguage'> &
  Omit<RevisionContent, 'translations' | 'pictures' | 'productImageIds'>;

/** The public-facing fields, from a revision or from the tour itself. */
const ownOf = (
  content: Omit<RevisionContent, 'translations' | 'pictures' | 'productImageIds'>,
) => ({
  contentLanguage: content.contentLanguage,
  name: content.name,
  summary: content.summary,
  description: content.description,
  highlights: content.highlights,
  included: content.included,
  excluded: content.excluded,
  importantInfo: content.importantInfo,
  terms: content.terms,
  seoTitle: content.seoTitle,
  seoDescription: content.seoDescription,
  destinations: content.destinations,
  destination: content.destination,
  category: content.category,
  difficulty: content.difficulty,
});

/** Tours' destinations and categories in the language each is read in, from the organisation's lists. */
const placeWords = async (tx: Tx, rows: { destinations: string[]; category: string }[]) => {
  const places = await placesNamed(
    tx,
    destinations,
    rows.flatMap((row) => row.destinations),
  );

  const categories = await placesNamed(
    tx,
    tourCategories,
    rows.map((row) => row.category),
  );

  return (
    row: { destinations: string[]; destination: string; category: string },
    language: (typeof CONTENT_LANGUAGES)[number],
  ) => {
    const shown = row.destinations.map((name) => placeIn(places, name, language));

    return {
      destinations: shown,
      // The same places in one line; a tour from before the list has only the line.
      destination: shown.length ? shown.join(', ').slice(0, 200) : row.destination,
      category: placeIn(categories, row.category, language),
    };
  };
};

/**
 * Each tour as the public reads it: its latest published revision's content, in `language` with
 * what fell back, and the itinerary that revision shows. A tour published before revisions, and
 * not changed since, is read from its own fields, which are still what was published.
 */
export const published = async <T extends Live>(
  tx: Tx,
  orgId: string,
  rows: T[],
  language: (typeof CONTENT_LANGUAGES)[number] | undefined,
) => {
  const ids = rows.map((row) => row.id);
  const revisions = await latestRevisions(tx, ids);

  const live = ids.some((id) => !revisions.has(id))
    ? await tx.select().from(tourTranslations).where(inArray(tourTranslations.tourId, ids))
    : [];

  const contentOf = (row: T) => ownOf(revisions.get(row.id)?.content ?? row);
  const placed = await placeWords(tx, rows.map(contentOf));

  return rows.map((row) => {
    const revision = revisions.get(row.id);
    const content = contentOf(row);

    const translations = revision
      ? revision.content.translations
      : live.filter((translation) => translation.tourId === row.id);

    const read = localized(content, translations, language);

    // Only a published revision's pictures: none before the first, never a draft's.
    const pictures = (revision?.content.pictures ?? []).map((picture) => {
      const words = wordsIn(picture, read.language, content.contentLanguage);

      return {
        url: imageUrl(orgId, row.id, picture.fileId),
        role: picture.role,
        alt: picture.decorative ? '' : words.alt,
        caption: words.caption,
      };
    });

    return {
      tour: {
        ...row,
        ...content,
        ...read.words,
        ...placed(content, read.language),
        language: read.language,
        fallback: read.fallback,
        approvedProductImageIds: revision?.content.productImageIds ?? row.legacyProductImageIds,
        images: pictures.map((picture) => picture.url),
      },
      pictures,
      itineraryId: revision ? revision.itineraryId : undefined,
    };
  });
};
