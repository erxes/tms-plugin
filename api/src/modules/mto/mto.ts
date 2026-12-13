import type { ORPCErrorConstructorMap } from '@orpc/server';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { mtoLink } from '#/db/schema/mto.ts';
import { logger } from '#/logger.ts';
import { callsCore, reads, readsCore, signedIn } from '#/orpc.ts';
import { MtoError, mtoCalls } from './client.ts';
import { MtoCode } from './code.ts';
import { forget, connectMto, linkAudit } from './connect.ts';
import { MtoLink, readLink, reportState, savedCode, shownLink } from './link.ts';
import { forgetMembership, lockedFor, membershipOf } from './membership.ts';
import { FormSessionAnswer, MembershipAnswer, MTO_PAGES } from './protocol.ts';
import { syncMto } from './sync.ts';

const mtoErrors = {
  MTO_REFUSED: {
    status: 400,
    message: 'MTO refused the code',
    data: z.object({ code: z.string() }),
  },
  MTO_UNREACHABLE: { status: 502, message: 'MTO did not answer' },
  UNTRUSTED_NETWORK: { status: 403, message: 'This erxes does not send to that MTO address' },
  NOT_CONNECTED: { status: 404, message: 'Connect to MTO first' },
};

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

const formErrors = {
  ...mtoErrors,
  NO_REGISTRATION: {
    status: 404,
    message: 'Register your company on the MTO website first',
  },
  WEBSITE_NOT_SET: { status: 409, message: 'MTO has not set its website address yet' },
  INVALID_CODE: {
    status: 409,
    message: 'MTO no longer knows the saved code: paste a new one in the MTO integration',
  },
  NOT_A_MEMBER: {
    status: 403,
    message: 'This page opens once your MTO membership is active',
  },
};

/** Asks MTO with the organisation's saved code and turns MTO's refusals into these errors. */
const askMto = async <T>(
  orgId: string,
  errors: ORPCErrorConstructorMap<typeof formErrors>,
  ask: (code: string) => Promise<T>,
) => {
  const link = await withOrg(orgId, readLink);

  if (!link) throw errors.NOT_CONNECTED();

  const code = await savedCode(orgId, link.secretId);

  return ask(code).catch((error: unknown) => {
    if (!(error instanceof MtoError)) throw error;

    switch (error.code) {
      case 'NOT_CONNECTED':
        throw errors.NOT_CONNECTED();
      case 'NO_REGISTRATION':
        throw errors.NO_REGISTRATION();
      case 'WEBSITE_NOT_SET':
        throw errors.WEBSITE_NOT_SET();
      case 'INVALID_CODE':
        throw errors.INVALID_CODE();
      case 'NOT_A_MEMBER':
        throw errors.NOT_A_MEMBER();
      case 'UNTRUSTED_NETWORK':
        throw errors.UNTRUSTED_NETWORK();
      case 'UNREACHABLE':
        throw errors.MTO_UNREACHABLE({ message: error.message });
      default:
        throw errors.MTO_REFUSED({ message: error.message, data: { code: error.code } });
    }
  });
};

/**
 * Whether the company's MTO membership is active, which opens MTO's members-only pages, and whether
 * TMS outside MTO is locked (`membership.ts`). Any member may ask, so the UI shows what the API
 * refuses.
 */
const membership = signedIn([], false)
  .route({
    summary:
      "Get the company's MTO membership: whether it is active, MTO's status (null with no registration), its end date, and whether Tours outside MTO is locked without it",
  })
  .output(MembershipAnswer.extend({ locked: z.boolean() }))
  .handler(async ({ context: { member } }) => ({
    ...(await membershipOf(member.orgId)),
    locked: await lockedFor(member),
  }));

/**
 * Opens one of MTO's pages for the company, the registration form by default: MTO answers a
 * website address that signs the frame in as the company's applicant for `expiresIn` seconds.
 * Pages other than the registration need an active membership. Each call makes a new address.
 */
const formSession = readsCore(PERMISSIONS.mtoRegister)
  .route({
    summary:
      "Get the address of the company's MTO registration form, or another MTO page for members, to show in a frame; it works for expiresIn seconds",
  })
  .errors(formErrors)
  .input(z.object({ page: z.enum(MTO_PAGES).default('registration') }).prefault({}))
  .output(FormSessionAnswer)
  .handler(async ({ input: { page }, context: { member }, errors }) =>
    askMto(member.orgId, errors, async (code) => mtoCalls.formSession(code, page)),
  );

export const mtoProcedures = { get, connect, sync, remove, membership, formSession };
