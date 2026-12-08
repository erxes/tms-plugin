import { and, arrayContains, eq } from 'drizzle-orm';
import express, { type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '#/config.ts';
import { core, unlessGone } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { itineraryDays, tours } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { publishedItinerary } from '#/modules/tours/itineraries.ts';

/** Stable address of a photo on a published tour or its current published itinerary. */
export const imageUrl = (orgId: string, tourId: string, fileId: string) =>
  `${config.publicUrl}/public/images/${[orgId, tourId, fileId].map(encodeURIComponent).join('/')}`;

interface Shown {
  id: string;
  productId: string | null;
}

/** The photos of the tours' products in core, by product; none when core does not answer. */
export const photosOf = async (orgId: string, rows: Shown[]) => {
  const ids = [...new Set(rows.flatMap((row) => row.productId ?? []))];
  const photos = new Map<string, string[]>();

  if (!ids.length) return photos;

  try {
    const { data } = await core.forOrg(orgId).products.lookup({ ids: ids.join(',') });

    for (const product of data) photos.set(product.id, product.imageIds);
  } catch (error) {
    logger.warn({ err: error, orgId, productIds: ids }, 'tour photos not read from core');
  }

  return photos;
};

/** The tour with `images`, its product's photos with the main one first, in place of `productId`. */
export const withImages =
  (orgId: string, photos: Map<string, string[]>) =>
  <T extends Shown>({ productId, ...row }: T) => ({
    ...row,
    images: (productId ? (photos.get(productId) ?? []) : []).map((fileId) =>
      imageUrl(orgId, row.id, fileId),
    ),
  });

const Params = z.object({ orgId: Id, tourId: Id, fileId: Id });

/** Core's storage links last minutes; a browser and this cache reuse one for a minute. */
const REUSE_MS = 60_000;
const links = new Map<string, { url: string; until: number; itineraryPhoto: boolean }>();

const publishedPhoto = (orgId: string, tourId: string, fileId: string) =>
  withOrg(orgId, async (tx) => {
    const [tour] = await tx
      .select({ productId: tours.productId })
      .from(tours)
      .where(and(eq(tours.id, tourId), eq(tours.status, 'published')));

    if (!tour) return null;

    const version = await publishedItinerary(tx, tourId);

    if (!version) return { ...tour, itineraryPhoto: false };

    if (version.coverImageId === fileId) return { ...tour, itineraryPhoto: true };

    const [day] = await tx
      .select({ id: itineraryDays.id })
      .from(itineraryDays)
      .where(
        and(
          eq(itineraryDays.itineraryId, version.id),
          arrayContains(itineraryDays.imageIds, [fileId]),
        ),
      )
      .limit(1);

    return { ...tour, itineraryPhoto: Boolean(day) };
  });

const linkOf = async (orgId: string, tourId: string, fileId: string) => {
  const tour = await publishedPhoto(orgId, tourId, fileId);

  if (!tour) return null;

  const key = `${orgId}/${tourId}/${fileId}`;
  const cached = links.get(key);

  // A cached product photo skips core for a minute; a dropped itinerary photo is checked again.
  if (cached && cached.until > Date.now() && (tour.itineraryPhoto || !cached.itineraryPhoto))
    return cached.url;

  if (!tour.itineraryPhoto) {
    if (!tour.productId) return null;

    const product = await unlessGone(core.forOrg(orgId).products.get({ id: tour.productId }));

    if (!product?.imageIds.includes(fileId)) return null;
  }

  const file = await core.forOrg(orgId).files.get({ id: fileId });

  if (!file.downloadUrl) return null;

  links.set(key, {
    url: file.downloadUrl,
    until: Date.now() + REUSE_MS,
    itineraryPhoto: tour.itineraryPhoto,
  });

  return file.downloadUrl;
};

/** `GET /public/images/{orgId}/{tourId}/{fileId}`: redirects to the photo's short-lived storage link. */
export const imagesRouter = (): Router => {
  const router = express.Router();

  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 1200,
      standardHeaders: true,
      legacyHeaders: false,
      message: { code: 'RATE_LIMITED', message: 'Too many requests, try again in a minute' },
    }),
  );
  router.get('/:orgId/:tourId/:fileId', async (req, res) => {
    const params = Params.safeParse(req.params);

    if (!params.success) {
      res.sendStatus(404);

      return;
    }

    const { orgId, tourId, fileId } = params.data;

    try {
      const url = await linkOf(orgId, tourId, fileId);

      if (!url) {
        res.sendStatus(404);

        return;
      }

      res.set('cache-control', `public, max-age=${REUSE_MS / 1000}`).redirect(302, url);
    } catch (error) {
      logger.warn({ err: error, orgId, tourId, fileId }, 'tour photo not served');
      res.sendStatus(404);
    }
  });

  return router;
};
