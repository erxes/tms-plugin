import { CoreTokenError } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { logger } from '#/logger.ts';
import { MtoError, mtoCalls } from './client.ts';
import { mtoUrlOf, trustedMto } from './code.ts';
import { connectMto } from './connect.ts';
import { readLink } from './link.ts';
import { savedCode } from './sync.ts';

/** Who the link records as making it when MTO provisions it. */
const PROVISIONER = 'mto:provision';

const PROVISION_ERRORS = {
  INVALID_CODE: { status: 401, message: 'MTO does not know this code' },
  UNTRUSTED_MTO: { status: 403, message: 'This erxes does not send to that MTO address' },
  WRONG_ORGANIZATION: { status: 403, message: 'The code is for another organisation' },
  ALREADY_LINKED: { status: 409, message: 'The organisation is linked with another MTO code' },
  NOT_READY: {
    status: 409,
    message: 'TMS is not installed here yet, or its secrets:write scope is not granted',
  },
  MTO_UNREACHABLE: { status: 502, message: 'MTO did not answer' },
};

const refusedByCore = (error: unknown) =>
  (error instanceof CoreTokenError && error.status < 500) ||
  (error instanceof ORPCError && ['SCOPE_REQUIRED', 'NOT_INSTALLED'].includes(String(error.code)));

/** Core refusing the plugin in this organisation, directly or as `passCoreError` passed it on. */
const notReady = (error: unknown) =>
  refusedByCore(error) || (error instanceof ORPCError && refusedByCore(error.cause));

/** The code the organisation is linked with now; null without a link. */
const linkedCode = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  return link ? savedCode(orgId, link.secretId) : null;
};

/**
 * `POST /api/mto-in/v1/provision`: a workspace MTO made for a member company. Accepted only for
 * an MTO `MTO_URLS` lists, whose status for the code expects this organisation, while the
 * organisation is linked with no other code; then it connects as a member pasting the code would.
 */
export const provision = os
  .route({ method: 'POST', path: '/provision', successStatus: 202 })
  .errors(PROVISION_ERRORS)
  .input(
    z.object({
      orgId: z.string().trim().min(1).max(100),
      code: z.string().trim().min(1).max(4000),
      member: z.object({ name: z.string().trim().max(200).default('') }).optional(),
    }),
  )
  .output(z.object({ accepted: z.literal(true) }))
  .handler(async ({ input: { orgId, code, member }, errors }) => {
    const url = mtoUrlOf(code);

    if (!url) throw errors.INVALID_CODE();

    if (!trustedMto(url)) throw errors.UNTRUSTED_MTO();

    try {
      const status = await mtoCalls.status(code);

      if (status.expectedOrgId !== orgId) throw errors.WRONG_ORGANIZATION();

      const linked = await linkedCode(orgId);

      if (linked !== null && linked !== code) throw errors.ALREADY_LINKED();

      await connectMto(orgId, PROVISIONER, code, member?.name);
    } catch (error) {
      if (notReady(error)) throw errors.NOT_READY();

      if (!(error instanceof MtoError)) throw error;

      if (error.code === 'INVALID_CODE') throw errors.INVALID_CODE();

      if (error.code === 'WRONG_ORGANIZATION') throw errors.WRONG_ORGANIZATION();

      logger.warn({ err: error, orgId }, 'MTO provisioning refused');

      throw errors.MTO_UNREACHABLE({ message: error.message });
    }

    return { accepted: true as const };
  });
