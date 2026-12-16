import { z } from 'zod';
import { mtoUrlOf, trustedMto } from './code.ts';
import {
  type ConnectBody,
  ConnectAnswer,
  ApplicationsAnswer,
  CompanyJob,
  type CompanyJobInput,
  CompanyJobsAnswer,
  MembershipAnswer,
  type RegistrationBody,
  RegistrationPage,
  RemovedAnswer,
  SentAnswer,
  type Stats,
  StatsAnswer,
  StatusAnswer,
  UploadAnswer,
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

type Body = { json: unknown } | { file: File };

const sent = (
  body: Body | undefined,
): { headers: Record<string, string>; body?: string | Blob } => {
  if (!body) return { headers: {} };

  if ('json' in body) {
    return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body.json) };
  }

  return {
    headers: {
      'content-type': body.file.type || 'application/octet-stream',
      'x-mto-filename': encodeURIComponent(body.file.name),
    },
    body: body.file,
  };
};

const call = async (code: string, method: string, path: string, body?: Body) => {
  const base = mtoUrlOf(code);

  if (!base) throw new MtoError('INVALID_CODE', 'The saved code is not an MTO connection code');

  if (!trustedMto(base)) throw untrusted();

  const request = sent(body);

  const response = await fetch(`${base}/network/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${code}`, ...request.headers },
    body: request.body,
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

const jobPath = (id: string) => `/my-jobs/${encodeURIComponent(id)}`;

/** MTO's calls (protocol v1), each sent with the whole code as the bearer token. */
export const mtoCalls = {
  connect: async (code: string, body: z.input<typeof ConnectBody>) =>
    answer(await call(code, 'POST', '/connect', { json: body }), ConnectAnswer),
  putStats: async (code: string, stats: Stats) =>
    answer(await call(code, 'PUT', '/stats', { json: stats }), StatsAnswer),
  status: async (code: string) => answer(await call(code, 'GET', '/status'), StatusAnswer),
  membership: async (code: string) =>
    answer(await call(code, 'GET', '/membership'), MembershipAnswer),
  registration: async (code: string, language: string) =>
    answer(
      await call(code, 'GET', `/registration?${new URLSearchParams({ language }).toString()}`),
      RegistrationPage,
    ),
  startRegistration: async (code: string, language: string) =>
    answer(
      await call(code, 'POST', `/registration?${new URLSearchParams({ language }).toString()}`),
      RegistrationPage,
    ),
  submitRegistration: async (code: string, body: RegistrationBody) =>
    answer(await call(code, 'PATCH', '/registration', { json: body }), SentAnswer),
  submitRenewal: async (code: string, body: RegistrationBody) =>
    answer(await call(code, 'PUT', '/registration/renewal', { json: body }), SentAnswer),
  uploadFile: async (code: string, file: File) =>
    answer(await call(code, 'POST', '/registration/files', { file }), UploadAnswer),
  myJobs: async (code: string) => answer(await call(code, 'GET', '/my-jobs'), CompanyJobsAnswer),
  createJob: async (code: string, job: z.infer<typeof CompanyJobInput>) =>
    answer(await call(code, 'POST', '/my-jobs', { json: job }), CompanyJob),
  updateJob: async (code: string, id: string, job: Partial<z.infer<typeof CompanyJobInput>>) =>
    answer(await call(code, 'PATCH', jobPath(id), { json: job }), CompanyJob),
  removeJob: async (code: string, id: string) =>
    answer(await call(code, 'DELETE', jobPath(id)), RemovedAnswer),
  jobApplications: async (code: string, id: string) =>
    answer(await call(code, 'GET', `${jobPath(id)}/applications`), ApplicationsAnswer),
  disconnect: async (code: string) => {
    await call(code, 'POST', '/disconnect');
  },
};
