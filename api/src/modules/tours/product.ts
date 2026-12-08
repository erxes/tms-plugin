import type { Product } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, unlessGone } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { PLUGIN } from '#/config.ts';
import { conflict } from '../shared.ts';

export interface ProductFields {
  name: string;
  code: string;
  description?: string;
  imageIds?: string[];
  currency: string;
}

const PRODUCT_FIELDS = ['name', 'code', 'description', 'currency'] as const;

export const productChanges = (current: ProductFields, fields: Partial<ProductFields>) =>
  Object.fromEntries(
    PRODUCT_FIELDS.flatMap((key) =>
      fields[key] !== undefined && fields[key] !== current[key] ? [[key, fields[key]]] : [],
    ),
  );

const Taken = z.object({ field: z.string(), id: z.string().optional() });

const CODE_TAKEN = 'Another product in erxes uses this code';

const takenProduct = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.code !== 'TAKEN') return undefined;

  return Taken.safeParse(error.data).data;
};

const passProductError = passCoreError('products');

const productRefused = (error: unknown): never => {
  if (takenProduct(error)?.field === 'code') throw conflict(CODE_TAKEN);

  return passProductError(error);
};

const productOf = (orgId: string) => core.forOrg(orgId).products;

/** The linked product owns the gallery. Its first image is the tour thumbnail. */
export const productImages = async (orgId: string, productId: string | null) => {
  if (!productId) return [];

  const product = await unlessGone(productOf(orgId).get({ id: productId })).catch(productRefused);

  return product?.imageIds ?? [];
};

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
