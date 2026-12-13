import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { mtoLink } from '#/db/schema/mto.ts';
import { logger } from '#/logger.ts';
import { mtoCalls, untrusted } from './client.ts';
import { mtoUrlOf, trustedMto } from './code.ts';
import { readLink } from './link.ts';
import { forgetMembership } from './membership.ts';
import { syncMto } from './sync.ts';

export const linkAudit = (tx: Tx, orgId: string, userId: string, action: 'connected' | 'removed') =>
  recordAudit(tx, {
    orgId,
    userId,
    action: `tms.mto.${action}`,
    targetType: 'mto_link',
    targetId: 'mto',
    targetLabel: 'MTO',
  });

/** Deletes a code from core's vault; one left behind is logged, never thrown. */
export const forget = (orgId: string, secretId: string, why: string) =>
  core
    .forOrg(orgId)
    .secrets.remove({ id: secretId })
    .then(() => undefined)
    .catch((error: unknown) => {
      logger.warn({ err: error, orgId }, why);
    });

/**
 * Connects the organisation with a code: the vault seals it, MTO ties it to the organisation
 * (`connect`, naming the member `name`), the link keeps the vault id, and the counts go out at
 * once. A code MTO refuses throws its `MtoError` and keeps nothing; a code that replaces another
 * deletes the old one.
 */
export const connectMto = async (orgId: string, userId: string, code: string, name = '') => {
  if (!trustedMto(mtoUrlOf(code) ?? '')) throw untrusted();

  const { id: secretId } = await core
    .forOrg(orgId)
    .secrets.save({ value: code })
    .catch(passCoreError('the vault'));

  const answer = await mtoCalls
    .connect(code, { member: { source: 'tms', sourceOrgId: orgId, name } })
    .catch(async (error: unknown) => {
      await forget(orgId, secretId, 'refused MTO code not removed from the vault');

      throw error;
    });

  const fields = {
    secretId,
    memberName: answer.network.memberName,
    status: answer.status,
    lastHash: null,
    lastError: null,
    connectedBy: userId,
  };

  const before = await withOrg(orgId, async (tx) => {
    const previous = await readLink(tx);

    await tx
      .insert(mtoLink)
      .values({ ...fields, orgId })
      .onConflictDoUpdate({ target: mtoLink.orgId, set: fields });
    await linkAudit(tx, orgId, userId, 'connected');

    return previous;
  });

  if (before) await forget(orgId, before.secretId, 'replaced MTO code not removed from the vault');

  forgetMembership(orgId);
  await syncMto(orgId, { force: true });
};
