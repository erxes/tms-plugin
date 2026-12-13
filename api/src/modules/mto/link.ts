import { getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { core, MTO_INTEGRATION } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { mtoLink } from '#/db/schema/mto.ts';
import { logger } from '#/logger.ts';

export type Link = typeof mtoLink.$inferSelect;

export type LinkChange = Partial<Omit<typeof mtoLink.$inferInsert, 'id' | 'orgId'>>;

const {
  orgId: _org,
  secretId: _secret,
  lastHash: _hash,
  ...shownColumns
} = getTableColumns(mtoLink);

/** The link as members see it: never the code's vault id or the hash of what was sent. */
export const MtoLink = createSelectSchema(mtoLink).omit({
  orgId: true,
  secretId: true,
  lastHash: true,
});

export const readLink = async (tx: Tx) => {
  const [row] = await tx.select().from(mtoLink);

  return row ?? null;
};

/** The code sealed in core's vault. */
export const savedCode = async (orgId: string, secretId: string) =>
  (await core.forOrg(orgId).secrets.read({ id: secretId })).value;

export const shownLink = async (tx: Tx) => {
  const [row] = await tx.select(shownColumns).from(mtoLink);

  return row ?? null;
};

export const changeLink = async (orgId: string, change: LinkChange) =>
  withOrg(orgId, async (tx) => {
    await tx.update(mtoLink).set(change);
  });

/** The tile's state: not set up without a code, attention while the last call failed. */
const stateOf = (link: Link | null) => {
  if (!link) return 'not-set-up' as const;

  return link.lastError ? ('attention' as const) : ('connected' as const);
};

/** Tells core where the MTO tile stands; a tile is only shown, so a failure is logged. */
export const reportState = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);
  const state = stateOf(link);

  await core
    .reportIntegration(orgId, MTO_INTEGRATION, state, link ? 1 : null)
    .catch((error: unknown) => {
      logger.warn({ err: error, orgId, state }, 'integration state not reported');
    });
};
