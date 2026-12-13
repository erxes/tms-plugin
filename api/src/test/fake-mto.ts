import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { ConnectBody, MTO_PAGES, Stats } from '#/modules/mto/protocol.ts';

interface Received {
  method: string;
  path: string;
  authorization: string;
  body: unknown;
}

interface Answer {
  status: number;
  body?: unknown;
}

interface MtoState {
  status: 'issued' | 'connected' | 'disconnected';
  down: boolean;
  /** The organisation the first `connect` tied the code to. */
  sourceOrgId: string | null;
  lastSentAt: string | null;
  /** The organisation a provisioned code is for; null for one staff made. */
  expectedOrgId: string | null;
  /** Whether the company registered on MTO's website, for `form-session`. */
  registered: boolean;
  /** MTO's `websiteUrl` setting; null when not set. */
  websiteUrl: string | null;
  /** MTO's staff status of the registration; `active` opens the members' pages. */
  membershipStatus: string | null;
  validUntil: string | null;
}

const MEMBER_NAME = 'Говийн аялал ХХК';

export const FORM_SESSION_SECONDS = 2 * 60 * 60;

const textOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.from(z.instanceof(Uint8Array).parse(chunk)));
  }

  return Buffer.concat(chunks).toString();
};

const network = () => ({ name: 'MTO', memberName: MEMBER_NAME });

const connected = (state: MtoState, body: unknown): Answer => {
  const parsed = ConnectBody.safeParse(body);

  if (!parsed.success) return { status: 400, body: { code: 'INVALID_MEMBER', message: 'Bad' } };

  const { sourceOrgId } = parsed.data.member;
  const tiedTo = state.sourceOrgId ?? state.expectedOrgId;

  if (tiedTo && tiedTo !== sourceOrgId) {
    return { status: 403, body: { code: 'WRONG_ORGANIZATION', message: 'Another organisation' } };
  }

  state.sourceOrgId = sourceOrgId;
  state.status = 'connected';

  return { status: 200, body: { network: network(), status: state.status } };
};

const notConnected = { status: 409, body: { code: 'NOT_CONNECTED', message: 'Connect first' } };

const statsTaken = (state: MtoState, body: unknown): Answer => {
  if (state.status !== 'connected') return notConnected;

  const parsed = Stats.safeParse(body);

  if (!parsed.success) return { status: 400, body: { code: 'INVALID_STATS', message: 'Bad' } };

  state.lastSentAt = parsed.data.sentAt;

  const rows = parsed.data.months.reduce((sum, month) => sum + month.countries.length, 0);

  return { status: 200, body: { status: state.status, rows } };
};

/** `GET /membership`: whether the company's registration is an active membership. */
const membership = (state: MtoState): Answer => {
  if (state.status !== 'connected') return notConnected;

  const status = state.registered ? state.membershipStatus : null;

  return {
    status: 200,
    body: { active: status === 'active', status, validUntil: status ? state.validUntil : null },
  };
};

const FormSessionBody = z.object({ page: z.enum(MTO_PAGES) }).nullable();

/** `POST /form-session`: the address of an MTO page, the registration with no body. */
const formSession = (state: MtoState, body: unknown): Answer => {
  if (state.status !== 'connected') return notConnected;

  const parsed = FormSessionBody.safeParse(body);

  if (!parsed.success) return { status: 400, body: { code: 'INVALID_PAGE', message: 'Bad' } };

  const page = parsed.data?.page ?? 'registration';

  if (!state.registered) {
    return { status: 404, body: { code: 'NO_REGISTRATION', message: 'Not registered' } };
  }

  if (page !== 'registration' && state.membershipStatus !== 'active') {
    return { status: 403, body: { code: 'NOT_A_MEMBER', message: 'Not an active member' } };
  }

  if (!state.websiteUrl) {
    return { status: 409, body: { code: 'WEBSITE_NOT_SET', message: 'No website' } };
  }

  return {
    status: 200,
    body: {
      url: `${state.websiteUrl}/embed/${page}#session=${randomBytes(16).toString('base64url')}`,
      expiresIn: FORM_SESSION_SECONDS,
    },
  };
};

const answersOf =
  (state: MtoState, known: { code: string }) =>
  (method: string, path: string, authorization: string, body: unknown): Answer => {
    if (state.down) return { status: 503, body: { code: 'DOWN', message: 'Down for a moment' } };

    if (authorization !== `Bearer ${known.code}` || state.status === 'disconnected') {
      return { status: 401, body: { code: 'INVALID_CODE', message: 'Unknown code' } };
    }

    const route = `${method} ${path}`;

    if (route === 'POST /connect') return connected(state, body);

    if (route === 'PUT /stats') return statsTaken(state, body);

    if (route === 'POST /form-session') return formSession(state, body);

    if (route === 'GET /membership') return membership(state);

    if (route === 'GET /status') {
      return {
        status: 200,
        body: {
          network: network(),
          status: state.status,
          lastSentAt: state.lastSentAt,
          expectedOrgId: state.expectedOrgId,
        },
      };
    }

    if (route === 'POST /disconnect') {
      state.status = 'disconnected';

      return { status: 204 };
    }

    return { status: 404, body: { code: 'NOT_FOUND', message: 'No such call' } };
  };

const codeFor = (url: string, secret: string) =>
  `mto1_${Buffer.from(JSON.stringify({ u: url, o: 'mto-org', c: 'link-1' })).toString('base64url')}.${secret}`;

/**
 * MTO as its network protocol describes it, on a local port: it answers each call, keeps what it
 * received, and refuses any code but the one it made.
 */
export const fakeMto = async () => {
  const received: Received[] = [];
  const known = { code: '' };

  const state: MtoState = {
    status: 'issued',
    down: false,
    sourceOrgId: null,
    lastSentAt: null,
    expectedOrgId: null,
    registered: true,
    websiteUrl: 'https://www.mto.example',
    membershipStatus: 'pending',
    validUntil: '2027-12-31',
  };

  const answerTo = answersOf(state, known);

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const text = await textOf(request);
    const path = (request.url ?? '').replace(/^\/api\/network\/v1/, '');
    const authorization = request.headers.authorization ?? '';
    const body: unknown = text ? JSON.parse(text) : null;

    received.push({ method: request.method ?? '', path, authorization, body });

    const answer = answerTo(request.method ?? '', path, authorization, body);

    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(answer.body === undefined ? undefined : JSON.stringify(answer.body));
  };

  const server = createServer((request, response) => {
    void respond(request, response);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('The fake MTO has no port');

  const url = `http://127.0.0.1:${address.port}/api`;

  known.code = codeFor(url, randomBytes(32).toString('base64url'));

  return {
    code: known.code,
    /** A code for this MTO that it never made. */
    wrongCode: codeFor(url, randomBytes(32).toString('base64url')),
    memberName: MEMBER_NAME,
    state,
    received,
    calls: () => received.map(({ method, path }) => `${method} ${path}`),
    /** The bodies of `PUT /stats`, oldest first. */
    stats: () =>
      received.filter(({ path }) => path === '/stats').map(({ body }) => Stats.parse(body)),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};
