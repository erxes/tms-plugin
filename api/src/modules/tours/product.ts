import type { Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { PLUGIN } from '#/config.ts';
import { conflict, refuse } from '../shared.ts';

export interface ProductFields {
  name: string;
  code: string;
  description?: string;
  currency: string;
}

const Taken = z.object({ field: z.string(), id: z.string().optional() });

const CODE_TAKEN = 'Another product in erxes uses this code';

const takenProduct = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.code !== 'TAKEN') return undefined;

  return Taken.safeParse(error.data).data;
};

const productRefused = (error: unknown): never => {
  if (takenProduct(error)?.field === 'code') throw conflict(CODE_TAKEN);

  if (error instanceof ORPCError && error.status < 500) {
    throw error.code === 'NOT_FOUND'
      ? refuse('BAD_REQUEST', 'This tour has no product in erxes', {}, { cause: error })
      : refuse(
          'BAD_REQUEST',
          "erxes refused this tour's product: {{message}}",
          { message: error.message },
          {
            cause: error,
          },
        );
  }

  throw refuse(
    'SERVICE_UNAVAILABLE',
    'erxes products could not be reached. Try again shortly.',
    {},
    {
      cause: error,
    },
  );
};

const productOf = (orgId: string) => core.forOrg(orgId).products;

export const tourOfProduct = (orgId: string, productId: string) =>
  withOrg(orgId, async (tx) => {
    const [tour] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(eq(tours.productId, productId))
      .limit(1);

    return tour;
  });

const adopt = async (orgId: string, error: unknown, fields: ProductFields) => {
  const taken = takenProduct(error);

  if (taken?.field !== 'code' || !taken.id) return productRefused(error);

  const product = await productOf(orgId).get({ id: taken.id }).catch(productRefused);

  if (!product.plugins.includes(PLUGIN) || (await tourOfProduct(orgId, product.id))) {
    throw conflict(CODE_TAKEN, {}, { productId: product.id });
  }

  return productOf(orgId)
    .update({ id: product.id, ...fields })
    .catch(productRefused);
};

export const createProduct = (orgId: string, fields: ProductFields): Promise<Product> =>
  productOf(orgId)
    .create({ kind: 'service', ...fields })
    .catch((error: unknown) => adopt(orgId, error, fields));

export const updateProduct = (orgId: string, id: string, fields: Partial<ProductFields>) =>
  productOf(orgId)
    .update({ id, ...fields })
    .catch(productRefused);

export const setProductArchived = (orgId: string, id: string, archived: boolean) =>
  (archived ? productOf(orgId).archive({ id }) : productOf(orgId).restore({ id })).catch(
    productRefused,
  );

export const productCopy = (product: Product) => ({
  productId: product.id,
  productSyncedAt: new Date(product.updatedAt),
});
