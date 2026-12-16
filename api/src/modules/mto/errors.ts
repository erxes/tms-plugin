import { ORPCError, type ORPCErrorConstructorMap } from '@orpc/server';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { MtoError } from './client.ts';
import { readLink, savedCode } from './link.ts';

export const mtoErrors = {
  MTO_REFUSED: {
    status: 400,
    message: 'MTO refused the code',
    data: z.object({ code: z.string() }),
  },
  MTO_UNREACHABLE: { status: 502, message: 'MTO did not answer' },
  UNTRUSTED_NETWORK: { status: 403, message: 'This erxes does not send to that MTO address' },
  NOT_CONNECTED: { status: 404, message: 'Connect to MTO first' },
};

export const memberErrors = {
  ...mtoErrors,
  NO_REGISTRATION: {
    status: 404,
    message: 'Your company has no MTO registration yet: start it here',
  },
  INVALID_CODE: {
    status: 409,
    message: 'MTO no longer knows the saved code: paste a new one in the MTO integration',
  },
  NOT_A_MEMBER: {
    status: 403,
    message: 'This page opens once your MTO membership is active',
  },
};

const BAD_REQUESTS = new Set([
  'BAD_REQUEST',
  'INVALID_QUERY',
  'INVALID_REGISTRATION',
  'INVALID_RENEWAL',
  'INVALID_JOB_OFFER',
  'TOO_LARGE',
]);

const refusal = (error: MtoError, errors: ORPCErrorConstructorMap<typeof memberErrors>) => {
  switch (error.code) {
    case 'NOT_CONNECTED':
      return errors.NOT_CONNECTED();
    case 'NO_REGISTRATION':
      return errors.NO_REGISTRATION();
    case 'INVALID_CODE':
      return errors.INVALID_CODE();
    case 'NOT_A_MEMBER':
      return errors.NOT_A_MEMBER();
    case 'UNTRUSTED_NETWORK':
      return errors.UNTRUSTED_NETWORK();
    case 'UNREACHABLE':
      return errors.MTO_UNREACHABLE({ message: error.message });
    case 'CONFLICT':
      return new ORPCError('CONFLICT', { message: error.message });
    case 'NOT_FOUND':
      return new ORPCError('NOT_FOUND', { message: error.message });
    case 'FORBIDDEN':
      return new ORPCError('FORBIDDEN', { message: error.message });
    default:
      return BAD_REQUESTS.has(error.code)
        ? new ORPCError('BAD_REQUEST', { message: error.message })
        : errors.MTO_REFUSED({ message: error.message, data: { code: error.code } });
  }
};

export const askMto = async <T>(
  orgId: string,
  errors: ORPCErrorConstructorMap<typeof memberErrors>,
  ask: (code: string) => Promise<T>,
) => {
  const link = await withOrg(orgId, readLink);

  if (!link) throw errors.NOT_CONNECTED();

  const code = await savedCode(orgId, link.secretId);

  return ask(code).catch((error: unknown) => {
    if (!(error instanceof MtoError)) throw error;

    throw refusal(error, errors);
  });
};
