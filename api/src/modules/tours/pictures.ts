import { CORE_API_PREFIX } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, arrayContains, count, eq, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, unlessGone } from '#/core.ts';
import { logger } from '#/logger.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { type CONTENT_LANGUAGES, itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { itineraryDayMedia, tourMedia, tourRevisions } from '#/db/schema/content.ts';
import { itineraryTemplates } from '#/db/schema/itineraryTemplates.ts';
import { conflict, refuse } from '../shared.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

/**
 * Whether the tour's core product shows this file: a photo imported from it stays the product's,
 * so taking it off the tour never deletes it in core. When core can't say, the file is kept.
 */
export const productShows = async (orgId: string, productId: string | null, fileId: string) => {
  if (!productId) return false;

  try {
    const product = await unlessGone(core.forOrg(orgId).products.get({ id: productId }));

    return Boolean(product?.imageIds.includes(fileId));
  } catch (error) {
    logger.warn({ err: error, orgId, productId, fileId }, 'product photos not read; file kept');

    return true;
  }
};

/** A core file's stable address for signed-in members: core checks who asks, then redirects. */
export const urlOf = (fileId: string) =>
  `${CORE_API_PREFIX}/files/${encodeURIComponent(fileId)}/download`;

/** The words that go with a picture, in each language, and whether it is only decoration. */
export const PictureWords = z.object({
  altMn: z.string().trim().max(250),
  altEn: z.string().trim().max(250),
  captionMn: z.string().trim().max(500),
  captionEn: z.string().trim().max(500),
  decorative: z.boolean(),
});

export type PictureWords = z.infer<typeof PictureWords>;

const ALT = { mn: 'altMn', en: 'altEn' } as const;
const CAPTION = { mn: 'captionMn', en: 'captionEn' } as const;

/**
 * A picture's alt text and caption in `language`, each falling back to the tour's own language
 * (`base`) when not written, as the tour's text does.
 */
export const wordsIn = (
  picture: Omit<PictureWords, 'decorative'>,
  language: Language,
  base: Language,
) => ({
  alt: picture[ALT[language]] || picture[ALT[base]],
  caption: picture[CAPTION[language]] || picture[CAPTION[base]],
});

/** Whether a picture lacks the alt text publishing needs: in the tour's own language. */
export const needsAlt = (picture: PictureWords, base: Language) =>
  !picture.decorative && !picture[ALT[base]];

/**
 * The file as core has it for this organisation: one this organisation's members uploaded, fully
 * stored, and a picture. Core answers only for the organisation the plugin asks as.
 */
export const pictureOf = async (orgId: string, fileId: string) => {
  const file = await core
    .forOrg(orgId)
    .files.get({ id: fileId })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.status === 403) {
        throw refuse(
          'FORBIDDEN',
          'Tours may not read files yet: an owner approves its new access in Settings › Plugins',
        );
      }

      if (error instanceof ORPCError && error.status === 404) {
        throw refuse('NOT_FOUND', 'No such file');
      }

      return passCoreError('files')(error);
    });

  if (file.status !== 'ready')
    throw conflict('The file is still uploading: add it once it is done');

  if (!file.contentType.startsWith('image/')) {
    throw conflict('Only pictures go on a tour: {{name}} is not one', { name: file.name });
  }

  return file;
};

/** A file shows once in a place: adding it again says so; any other failure goes on. */
export const onceIn =
  (index: string) =>
  (error: unknown): never => {
    if (uniqueViolation(error) === index) throw conflict('This picture is here already');

    throw error;
  };

const used = async (query: Promise<{ count: number }[]>) => ((await query)[0]?.count ?? 0) > 0;

/**
 * Whether the organisation still shows a file after one picture lets it go: on a tour, on an
 * itinerary day (published versions included) or in a published revision. Only a file used
 * nowhere is safe to delete from core.
 */
export const stillUsed = async (
  tx: Tx,
  fileId: string,
  without: { tourMediaId?: string; dayMediaId?: string },
) =>
  (await used(
    tx
      .select({ count: count() })
      .from(itineraryTemplates)
      .where(
        or(
          eq(itineraryTemplates.coverImageId, fileId),
          sql`${itineraryTemplates.pictures} @> ${JSON.stringify([{ fileId }])}::jsonb`,
        ),
      ),
  )) ||
  (await used(
    tx
      .select({ count: count() })
      .from(tourMedia)
      .where(
        and(
          eq(tourMedia.fileId, fileId),
          without.tourMediaId ? ne(tourMedia.id, without.tourMediaId) : undefined,
        ),
      ),
  )) ||
  (await used(
    tx
      .select({ count: count() })
      .from(itineraryDayMedia)
      .where(
        and(
          eq(itineraryDayMedia.fileId, fileId),
          without.dayMediaId ? ne(itineraryDayMedia.id, without.dayMediaId) : undefined,
        ),
      ),
  )) ||
  (await used(
    tx.select({ count: count() }).from(itineraries).where(eq(itineraries.coverImageId, fileId)),
  )) ||
  (await used(
    tx
      .select({ count: count() })
      .from(itineraryDays)
      .where(arrayContains(itineraryDays.imageIds, [fileId])),
  )) ||
  (await used(
    tx
      .select({ count: count() })
      .from(tours)
      .where(
        or(
          arrayContains(tours.legacyProductImageIds, [fileId]),
          arrayContains(tours.productImageIds, [fileId]),
        ),
      ),
  )) ||
  (await used(
    tx
      .select({ count: count() })
      .from(tourRevisions)
      .where(
        sql`(${tourRevisions.content} -> 'pictures' @> ${JSON.stringify([{ fileId }])}::jsonb or ${tourRevisions.content} -> 'productImageIds' @> ${JSON.stringify([fileId])}::jsonb)`,
      ),
  ));

/** Of these files, the ones nothing shows any more: safe to delete from core. */
export const unusedOf = async (tx: Tx, fileIds: Iterable<string>) => {
  const unused: string[] = [];

  await inOrder([...new Set(fileIds)], async (fileId) => {
    if (!(await stillUsed(tx, fileId, {}))) unused.push(fileId);
  });

  return unused;
};

/** What taking a picture off answers: core keeps the file unless nothing uses it any more. */
export const Released = z.object({
  id: z.string(),
  fileId: z.string(),
  /** Still shown somewhere: delete it from core's storage only when false. */
  stillUsed: z.boolean(),
});
