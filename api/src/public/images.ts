import { and, arrayContains, eq } from 'drizzle-orm';
import express, { type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '#/config.ts';
import { core, unlessGone } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { itineraryDayMedia } from '#/db/schema/content.ts';
import { itineraryDays, tours } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { latestRevisions } from '#/modules/tours/revisions.ts';
import { publishedItinerary } from '#/modules/tours/itineraries.ts';
import { Id } from '#/modules/shared.ts';
import { destinationShows } from '#/modules/places/uses.ts';
import { shows as websiteShows } from '#/modules/website/store.ts';

/**
 * Tour pictures for a channel's website: the pictures of the tour's published content, which need
 * a member or the plugin to read in core. This address works in an `<img src>` with no key, and
 * only for a picture of a published catalogue tour's latest revision.
 */
export const imageUrl = (orgId: string, tourId: string, fileId: string) =>
  `${config.publicUrl}/public/images/${[orgId, tourId, fileId].map(encodeURIComponent).join('/')}`;

/** The photos of the tours' core products, by product; none when core does not answer. */
const photosOf = async (orgId: string, productIds: string[]) => {
  const ids = [...new Set(productIds)];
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

/**
 * Tours with no published pictures show their core product's photos, as before the builder: a
 * tour's own pictures take over once a published revision has any. A private trip has no product.
 */
export const withProductPhotos = async <
  T extends {
    id: string;
    productId: string | null;
    images: string[];
    approvedProductImageIds: string[] | null;
  },
>(
  orgId: string,
  rows: T[],
) => {
  const lacking = rows.flatMap((row) =>
    !row.images.length && row.approvedProductImageIds === null && row.productId
      ? [row.productId]
      : [],
  );

  const photos = await photosOf(orgId, lacking);

  return rows.map((row) =>
    row.images.length || !row.productId
      ? row
      : {
          ...row,
          images: (row.approvedProductImageIds ?? photos.get(row.productId) ?? []).map((fileId) =>
            imageUrl(orgId, row.id, fileId),
          ),
        },
  );
};

/** A destination's own picture for a channel's website: the one its record holds now. */
export const destinationImageUrl = (orgId: string, destinationId: string, fileId: string) =>
  `${config.publicUrl}/public/images/destinations/${[orgId, destinationId, fileId].map(encodeURIComponent).join('/')}`;

const Params = z.object({ orgId: Id, tourId: Id, fileId: Id });

/** Core's storage links last minutes; a browser and this cache reuse one for a minute. */
const REUSE_MS = 60_000;
const links = new Map<string, { url: string; until: number }>();

/**
 * Whether the file shows publicly, for a tour on sale: a picture of its latest published revision;
 * for a tour with none, one of its core product's photos, as before the builder.
 */
const shown = async (orgId: string, tourId: string, fileId: string) => {
  const tour = await withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ productId: tours.productId, legacyProductImageIds: tours.legacyProductImageIds })
      .from(tours)
      .where(and(eq(tours.id, tourId), eq(tours.status, 'published'), eq(tours.kind, 'product')));

    if (!row) return null;

    const revision = (await latestRevisions(tx, [tourId])).get(tourId);

    const itinerary =
      revision?.itineraryId === null
        ? undefined
        : await publishedItinerary(tx, tourId, revision?.itineraryId);

    const [day] =
      itinerary && itinerary.coverImageId !== fileId
        ? await tx
            .select({ id: itineraryDays.id })
            .from(itineraryDays)
            .where(
              and(
                eq(itineraryDays.itineraryId, itinerary.id),
                arrayContains(itineraryDays.imageIds, [fileId]),
              ),
            )
            .limit(1)
        : [];

    const [picture] =
      itinerary && !day
        ? await tx
            .select({ id: itineraryDayMedia.id })
            .from(itineraryDayMedia)
            .where(
              and(
                eq(itineraryDayMedia.itineraryId, itinerary.id),
                eq(itineraryDayMedia.fileId, fileId),
              ),
            )
            .limit(1)
        : [];

    return {
      productId: row.productId,
      approvedProductImageIds: revision?.content.productImageIds ?? row.legacyProductImageIds,
      pictures: revision?.content.pictures ?? [],
      itineraryImage: itinerary?.coverImageId === fileId || Boolean(day ?? picture),
    };
  });

  if (!tour) return false;

  if (tour.itineraryImage) return true;

  if (tour.pictures.length) return tour.pictures.some((picture) => picture.fileId === fileId);

  if (tour.approvedProductImageIds !== null) return tour.approvedProductImageIds.includes(fileId);

  if (!tour.productId) return false;

  const product = await unlessGone(core.forOrg(orgId).products.get({ id: tour.productId }));

  return Boolean(product?.imageIds.includes(fileId));
};

/**
 * Redirects to the file's short-lived storage link when the public may see it. A link given is
 * reused for a minute under `key` (the address asked), check included; a preview's never.
 */
const send = async (
  res: Response,
  key: string | null,
  { shows, orgId, fileId }: { shows: () => Promise<boolean>; orgId: string; fileId: string },
) => {
  try {
    if (!(await shows())) {
      res.sendStatus(404);

      return;
    }

    const cached = key ? links.get(key) : undefined;
    let url = cached && cached.until > Date.now() ? cached.url : null;

    if (!url) {
      url = (await core.forOrg(orgId).files.get({ id: fileId })).downloadUrl ?? null;

      if (url && key) links.set(key, { url, until: Date.now() + REUSE_MS });
    }

    if (!url) {
      res.sendStatus(404);

      return;
    }

    res
      .set(
        'cache-control',
        key?.startsWith('website/') || key?.startsWith('destinations/')
          ? `public, max-age=${REUSE_MS / 1000}`
          : 'private, no-store',
      )
      .redirect(302, url);
  } catch (error) {
    logger.warn({ err: error, orgId, fileId }, 'picture not served');
    res.sendStatus(404);
  }
};

const WebsiteParams = z.object({ orgId: Id, channelId: Id, fileId: Id });

const DestinationParams = z.object({ orgId: Id, destinationId: Id, fileId: Id });

const Preview = z.object({ preview: z.string().max(200).optional() });

/**
 * `GET /public/images/{orgId}/{tourId}/{fileId}` (a tour's photo) and
 * `GET /public/images/website/{orgId}/{channelId}/{fileId}` (a website's picture) and
 * `GET /public/images/destinations/{orgId}/{destinationId}/{fileId}` (a destination's): each redirects to
 * the file's short-lived storage link, only for a picture the public may see.
 */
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
  // A website's logo, favicon or hero picture: published, or in a draft a preview link opens.
  router.get('/website/:orgId/:channelId/:fileId', async (req, res) => {
    const params = WebsiteParams.safeParse(req.params);
    const query = Preview.safeParse(req.query);

    if (!params.success || !query.success) {
      res.sendStatus(404);

      return;
    }

    const { orgId, channelId, fileId } = params.data;
    const preview = query.data.preview ?? null;

    await send(res, preview ? null : `website/${orgId}/${channelId}/${fileId}`, {
      shows: () => withOrg(orgId, (tx) => websiteShows(tx, channelId, fileId, preview)),
      orgId,
      fileId,
    });
  });
  router.get('/destinations/:orgId/:destinationId/:fileId', async (req, res) => {
    const params = DestinationParams.safeParse(req.params);

    if (!params.success) {
      res.sendStatus(404);

      return;
    }

    const { orgId, destinationId, fileId } = params.data;

    await send(res, `destinations/${orgId}/${destinationId}/${fileId}`, {
      shows: () => withOrg(orgId, (tx) => destinationShows(tx, destinationId, fileId)),
      orgId,
      fileId,
    });
  });
  router.get('/:orgId/:tourId/:fileId', async (req, res) => {
    const params = Params.safeParse(req.params);

    if (!params.success) {
      res.sendStatus(404);

      return;
    }

    const { orgId, tourId, fileId } = params.data;

    await send(res, `${orgId}/${tourId}/${fileId}`, {
      shows: () => shown(orgId, tourId, fileId),
      orgId,
      fileId,
    });
  });

  return router;
};
