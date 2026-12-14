import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { mtoLink } from '#/db/schema/mto.ts';
import { logger } from '#/logger.ts';
import { callsCore, reads, signedIn } from '#/orpc.ts';
import { MtoError, mtoCalls } from './client.ts';
import { MtoCode } from './code.ts';
import { forget, connectMto, linkAudit } from './connect.ts';
import { mtoErrors } from './errors.ts';
import { MtoLink, readLink, reportState, savedCode, shownLink } from './link.ts';
import { forgetMembership, lockedFor, membershipOf } from './membership.ts';
import { memberProcedures } from './members.ts';
import { MembershipAnswer } from './protocol.ts';
import { syncMto } from './sync.ts';

/** What MTO's refusals mean to the member; any other shows MTO's own message. */
const REFUSALS: Record<string, string> = {
  INVALID_CODE: 'MTO does not know this code: ask MTO for a new one',
  WRONG_ORGANIZATION: 'Another organisation already uses this code',
};

const MANAGE = PERMISSIONS.settingsManage;

const get = reads(MANAGE)
  .route({
    summary:
      "Get the organisation's MTO link: the member's name in MTO, its status, the last send and its error; null when not connected",
  })
  .output(MtoLink.nullable())
  .handler(({ context: { tx } }) => shownLink(tx));

/** The link after a change; it exists, as the caller has just made or checked it. */
const shown = async (orgId: string) => MtoLink.parse(await withOrg(orgId, shownLink));

/**
 * Saves a connection code MTO staff made: core's vault seals it, MTO checks it (`connect`), and
 * the counts go out at once. A code MTO refuses saves nothing.
 */
const connect = callsCore(MANAGE)
  .route({
    summary:
      'Connect to MTO with the code MTO staff made (mto1_…): seals it in the vault and sends the tourist counts at once',
  })
  .errors(mtoErrors)
  .input(z.object({ code: MtoCode }))
  .output(MtoLink)
  .handler(async ({ input: { code }, context: { member }, errors }) => {
    await connectMto(member.orgId, member.userId, code).catch((error: unknown) => {
      if (!(error instanceof MtoError)) throw error;

      if (error.code === 'UNTRUSTED_NETWORK') throw errors.UNTRUSTED_NETWORK();

      if (error.code === 'UNREACHABLE') throw errors.MTO_UNREACHABLE({ message: error.message });

      throw errors.MTO_REFUSED({
        message: REFUSALS[error.code] ?? error.message,
        data: { code: error.code },
      });
    });

    return shown(member.orgId);
  });

/** Sends the counts now, changed or not. A refusal shows as the link's `lastError`. */
const sync = callsCore(MANAGE)
  .route({
    summary:
      'Send MTO the tourist counts of the last 13 months now; a refusal is kept as lastError',
  })
  .errors(mtoErrors)
  .output(MtoLink)
  .handler(async ({ context: { member }, errors }) => {
    if (!(await withOrg(member.orgId, readLink))) throw errors.NOT_CONNECTED();

    await syncMto(member.orgId, { force: true });

    return shown(member.orgId);
  });

/** Disconnects from MTO (best effort), deletes the code from the vault and forgets the link. */
const remove = callsCore(MANAGE)
  .route({
    summary: 'Disconnect from MTO, delete the code from the vault and forget the link',
  })
  .errors(mtoErrors)
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ context: { member }, errors }) => {
    const orgId = member.orgId;
    const link = await withOrg(orgId, readLink);

    if (!link) throw errors.NOT_CONNECTED();

    await savedCode(orgId, link.secretId)
      .then(async (code) => mtoCalls.disconnect(code))
      .catch((error: unknown) => {
        logger.warn({ err: error, orgId }, 'MTO disconnect failed');
      });
    await forget(orgId, link.secretId, 'MTO code not removed from the vault');
    await withOrg(orgId, async (tx) => {
      await tx.delete(mtoLink);
      await linkAudit(tx, orgId, member.userId, 'removed');
    });
    forgetMembership(orgId);
    await reportState(orgId);

    return { ok: true as const };
  });

/**
 * Whether the company's MTO membership is active, which opens MTO's members-only pages, and whether
 * TMS outside MTO is locked (`membership.ts`). Any member may ask, so the UI shows what the API
 * refuses.
 */
const membership = signedIn([], false)
  .route({
    summary:
      "Get the company's MTO membership: whether it is active, MTO's status (null with no registration), its end date, whether Tours outside MTO is locked without it, and whether Tours is connected to MTO",
  })
  .output(MembershipAnswer.extend({ locked: z.boolean(), connected: z.boolean() }))
  .handler(async ({ context: { member } }) => ({
    ...(await membershipOf(member.orgId)),
    locked: await lockedFor(member),
    connected: (await withOrg(member.orgId, readLink)) !== null,
  }));

export const mtoProcedures = { get, connect, sync, remove, membership, ...memberProcedures };
