import { enqueueJob } from '@erxes/plugin-sdk';
import { LINK_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { linkTyped } from './customers/typed.ts';
import { linkSuppliers } from './suppliers/backfill.ts';
import { linkTours } from './tours/backfill.ts';

export const linkAll = async (orgId: string) => {
  const linked = (await linkTyped(orgId)) + (await linkTours(orgId)) + (await linkSuppliers(orgId));

  if (linked) {
    await withOrg(orgId, (tx) =>
      enqueueJob(tx, { orgId, name: LINK_JOB, dedupeKey: `${LINK_JOB}:${Date.now()}` }),
    );
  }

  return linked;
};
