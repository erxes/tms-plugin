import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { mtoCalls } from './client.ts';
import { changeLink, type Link, type LinkChange, readLink, reportState } from './link.ts';
import { buildStats, statsHash } from './stats.ts';

/** The code sealed in core's vault. */
export const savedCode = async (orgId: string, secretId: string) =>
  (await core.forOrg(orgId).secrets.read({ id: secretId })).value;

const sent = async (orgId: string, link: Link, force: boolean): Promise<LinkChange> => {
  const code = await savedCode(orgId, link.secretId);
  const stats = await withOrg(orgId, (tx) => buildStats(tx));
  const hash = statsHash(stats);

  if (!force && hash === link.lastHash) {
    const answer = await mtoCalls.status(code);

    return { status: answer.status, memberName: answer.network.memberName, lastError: null };
  }

  const answer = await mtoCalls.putStats(code, stats);

  return { status: answer.status, lastHash: hash, lastPushedAt: new Date(), lastError: null };
};

const attempt = async (orgId: string, link: Link, force: boolean): Promise<LinkChange> => {
  try {
    return await sent(orgId, link, force);
  } catch (error) {
    logger.warn({ err: error, orgId }, 'MTO sync failed');

    return { lastError: error instanceof Error ? error.message : String(error) };
  }
};

/**
 * Sends MTO the tourist counts when they changed since the last ones it took, or always with
 * `force`; otherwise asks MTO where the link stands. A failed call is kept as `lastError` and
 * puts the tile in attention; it never throws. Answers whether the counts went out.
 */
export const syncMto = async (orgId: string, { force = false } = {}) => {
  const link = await withOrg(orgId, readLink);

  if (!link) return false;

  const change = await attempt(orgId, link, force);

  await changeLink(orgId, change);
  await reportState(orgId);

  return change.lastPushedAt !== undefined;
};

/** The hourly `mto.push` job: 1 when it sent counts, else 0. */
export const pushMto = async (orgId: string) => ((await syncMto(orgId)) ? 1 : 0);
