import type { Product } from '@erxes/core-contract';
import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { core, unlessGone } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { tourOfProduct } from './product.ts';

const codeFor = async (orgId: string, tourId: string, product: Product) => {
  if (!product.code) return undefined;

  const clash = await withOrg(orgId, async (tx) => {
    const [other] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(sql`lower(${tours.code}) = lower(${product.code})`, ne(tours.id, tourId)))
      .limit(1);

    return other;
  });

  if (!clash) return product.code;

  logger.warn(
    { orgId, tourId, productId: product.id, code: product.code, otherTourId: clash.id },
    'product code taken by another tour; the tour keeps its code',
  );

  return undefined;
};

export const refreshTour = async (orgId: string, productId: string) => {
  const tour = await tourOfProduct(orgId, productId);

  if (!tour) return;

  const product = await unlessGone(core.forOrg(orgId).products.get({ id: productId }));

  if (!product) return;

  const updatedAt = new Date(product.updatedAt);
  const code = await codeFor(orgId, tour.id, product);

  await withOrg(orgId, (tx) =>
    tx
      .update(tours)
      .set({
        name: product.name,
        description: product.description ?? '',
        ...(code && { code }),
        productSyncedAt: updatedAt,
        productImageIds: product.imageIds,
      })
      .where(
        and(
          eq(tours.id, tour.id),
          or(isNull(tours.productSyncedAt), lt(tours.productSyncedAt, updatedAt)),
        ),
      ),
  );
};
