import { and, asc, eq, isNull } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { skipRefused } from '../shared.ts';
import { createProduct, productCopy, setProductArchived } from './product.ts';

const BATCH = 40;

const unlinkedTours = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({
        id: tours.id,
        name: tours.name,
        code: tours.code,
        description: tours.description,
        currency: tours.currency,
        status: tours.status,
      })
      .from(tours)
      // A private trip is no product: it stays out of core's catalogue.
      .where(and(isNull(tours.productId), eq(tours.kind, 'product')))
      .orderBy(asc(tours.createdAt), asc(tours.id))
      .limit(BATCH),
  );

type Unlinked = Awaited<ReturnType<typeof unlinkedTours>>[number];

const linkTour = async (orgId: string, tour: Unlinked) => {
  const product = await createProduct(orgId, {
    name: tour.name,
    code: tour.code,
    description: tour.description,
    currency: tour.currency,
  });

  if (tour.status === 'archived') await setProductArchived(orgId, product.id, true);

  const linked = await withOrg(orgId, (tx) =>
    tx
      .update(tours)
      .set(productCopy(product))
      .where(and(eq(tours.id, tour.id), isNull(tours.productId)))
      .returning({ id: tours.id }),
  );

  logger.info(
    { orgId, tourId: tour.id, productId: product.id, linked: linked.length > 0 },
    'tour linked to its core product',
  );

  return 1;
};

export const linkTours = async (orgId: string) => {
  let linked = 0;

  await inOrder(await unlinkedTours(orgId), async (tour) => {
    linked += await linkTour(orgId, tour).catch(skipRefused({ orgId, tourId: tour.id }));
  });

  return linked;
};
