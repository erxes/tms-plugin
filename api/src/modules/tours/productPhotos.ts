import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tourMedia } from '#/db/schema/content.ts';
import { callsCore } from '#/orpc.ts';
import { Id } from '../shared.ts';
import { changing, Media, mediaColumns, placeFor, shown } from './media.ts';
import { pictureOf } from './pictures.ts';
import { loadTour } from './tours.ts';

/**
 * The tour's core product photos it doesn't have yet, added as its pictures in the product's
 * order; the first is the cover when the tour has none. A member asks for it: the tour's
 * pictures are its own, and the product's are never copied on their own. A file that isn't a
 * picture core can show yet is passed over.
 */
const importProductPhotos = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      "Add the tour's core product photos it doesn't have yet as its pictures, in the product's order",
  })
  .input(z.object({ tourId: Id }))
  .output(z.array(Media))
  .handler(async ({ input: { tourId }, context: { member } }) => {
    const tour = await withOrg(member.orgId, (tx) => loadTour(tx, tourId));

    if (!tour.productId) return [];

    const product = await core.forOrg(member.orgId).products.get({ id: tour.productId });

    const files = (
      await Promise.allSettled(product.imageIds.map((id) => pictureOf(member.orgId, id)))
    ).flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));

    return withOrg(member.orgId, async (tx) => {
      const have = new Set(
        (
          await tx
            .select({ fileId: tourMedia.fileId })
            .from(tourMedia)
            .where(eq(tourMedia.tourId, tourId))
        ).map((row) => row.fileId),
      );

      const fresh = files.filter((file) => !have.has(file.id));

      if (!fresh.length) return [];

      const change = await changing(tx, member, tourId, 'pictures');
      const { position, covered } = await placeFor(tx, tourId);

      const saved = await tx
        .insert(tourMedia)
        .values(
          fresh.map((file, index) => ({
            orgId: member.orgId,
            tourId,
            fileId: file.id,
            role: !covered && index === 0 ? ('cover' as const) : ('gallery' as const),
            position: position + index,
            name: file.name,
            contentType: file.contentType,
            createdBy: member.userId,
          })),
        )
        .returning(mediaColumns);

      await change.done();

      return saved.map(shown);
    });
  });

export const productPhotoProcedures = { importProductPhotos };
