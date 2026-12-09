import { enqueueJob } from '@erxes/plugin-sdk';
import { LINK_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { linkTyped } from './customers/typed.ts';
import { linkSuppliers } from './suppliers/backfill.ts';
import { linkTours } from './tours/backfill.ts';
import { expireQuotations } from './quotations/lifecycle.ts';
import { moveTourTypes } from './tours/legacyType.ts';
import { listPlaces } from './tours/words.ts';
import { captureLegacyGalleries } from './tours/product.ts';
import { reviseLegacy } from './tours/revisions.ts';

export const linkAll = async (orgId: string) => {
  // Moving legacy tour types, listing places and expiring quotations finish in one run each, so they don't count
  // towards running again.
  await moveTourTypes(orgId);
  // Revisions first: revision 1 keeps a tour exactly as the public read it.
  await captureLegacyGalleries(orgId);
  await reviseLegacy(orgId);
  await listPlaces(orgId);
  await expireQuotations(orgId);

  const linked = (await linkTyped(orgId)) + (await linkTours(orgId)) + (await linkSuppliers(orgId));

  if (linked) {
    await withOrg(orgId, (tx) =>
      enqueueJob(tx, { orgId, name: LINK_JOB, dedupeKey: `${LINK_JOB}:${Date.now()}` }),
    );
  }

  return linked;
};
