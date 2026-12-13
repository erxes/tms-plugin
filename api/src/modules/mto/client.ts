import { z } from 'zod';
import { mtoUrlOf, trustedMto } from './code.ts';
import {
  type ConnectBody,
  ConnectAnswer,
  FormSessionAnswer,
  MembershipAnswer,
  type MtoPage,
  type Stats,
  StatsAnswer,
  StatusAnswer,
} from './protocol.ts';

const TIMEOUT_MS = 15_000;

const MESSAGE_MAX = 300;

/** A call MTO refused or never answered; `code` is MTO's (`INVALID_CODE`) or ours (`UNREACHABLE`). */
export class MtoError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'MtoError';
    this.code = code;
  }
}

export const untrusted = () =>
  new MtoError('UNTRUSTED_NETWORK', 'This erxes does not send to that MTO address');

const Refusal = z.object({
  code: z.string().max(100).optional(),
  message: z.string().optional(),
});

const refusalOf = async (response: Response) => {
  const body = Refusal.safeParse(await response.json().catch(() => null));
  const code = (body.success && body.data.code) || `HTTP_${response.status}`;
  const message = (body.success && body.data.message) || `MTO answered ${response.status}`;

  return new MtoError(code, message.slice(0, MESSAGE_MAX));
};

const call = async (code: string, method: string, path: string, body?: unknown) => {
  const base = mtoUrlOf(code);

  if (!base) throw new MtoError('INVALID_CODE', 'The saved code is not an MTO connection code');

  if (!trustedMto(base)) throw untrusted();

  const response = await fetch(`${base}/network/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${code}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // A listed MTO must not send the plugin, with its code, to another address.
    redirect: 'error',
  }).catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);

    throw new MtoError('UNREACHABLE', `Could not reach MTO: ${reason}`);
  });

  if (!response.ok) throw await refusalOf(response);

  return response;
};

const answer = async <T>(response: Response, schema: z.ZodType<T>) => {
  const parsed = schema.safeParse(await response.json().catch(() => null));

  if (!parsed.success) throw new MtoError('BAD_ANSWER', 'MTO sent an answer it should not');

  return parsed.data;
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether the workspace frames this address: https, or http on this computer in development. */
const framable = (url: string) => {
  const { protocol, hostname } = new URL(url);

  return protocol === 'https:' || (protocol === 'http:' && LOCAL_HOSTS.has(hostname));
};

/** MTO's calls (protocol v1), each sent with the whole code as the bearer token. */
export const mtoCalls = {
  connect: async (code: string, body: z.input<typeof ConnectBody>) =>
    answer(await call(code, 'POST', '/connect', body), ConnectAnswer),
  putStats: async (code: string, stats: Stats) =>
    answer(await call(code, 'PUT', '/stats', stats), StatsAnswer),
  status: async (code: string) => answer(await call(code, 'GET', '/status'), StatusAnswer),
  membership: async (code: string) =>
    answer(await call(code, 'GET', '/membership'), MembershipAnswer),
  formSession: async (code: string, page: MtoPage) => {
    const session = await answer(
      await call(code, 'POST', '/form-session', { page }),
      FormSessionAnswer,
    );

    if (!framable(session.url)) {
      throw new MtoError('BAD_ANSWER', 'MTO sent a form address that is not https');
    }

    return session;
  },
  disconnect: async (code: string) => {
    await call(code, 'POST', '/disconnect');
  },
};
