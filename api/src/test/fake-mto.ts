import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { ConnectBody, Stats } from '#/modules/mto/protocol.ts';
import {
  type Answer,
  MEMBER_NAME,
  memberAnswer,
  type MtoState,
  notConnected,
  type Received,
} from './fake-mto-members.ts';

const bytesOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.from(z.instanceof(Uint8Array).parse(chunk)));
  }

  return Buffer.concat(chunks);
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

const answersOf =
  (state: MtoState, known: { code: string }) =>
  (request: Received): Answer => {
    const { method, path, authorization, body } = request;

    if (state.down) return { status: 503, body: { code: 'DOWN', message: 'Down for a moment' } };

    if (authorization !== `Bearer ${known.code}` || state.status === 'disconnected') {
      return { status: 401, body: { code: 'INVALID_CODE', message: 'Unknown code' } };
    }

    const route = `${method} ${path}`;

    if (route === 'POST /connect') return connected(state, body);

    if (route === 'PUT /stats') return statsTaken(state, body);

    if (route === 'GET /membership') return membership(state);

    const member = memberAnswer(state, request);

    if (member) return member;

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
    registrationStatus: 'draft',
    answers: {},
    branchIds: [],
    renewalDue: false,
    renewalAnswers: null,
    membershipStatus: 'pending',
    validUntil: '2027-12-31',
    jobs: [],
    appliedTo: [],
  };

  const answerTo = answersOf(state, known);

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const bytes = await bytesOf(request);
    const url = new URL(request.url ?? '', 'http://mto.invalid');
    const json = request.headers['content-type'] === 'application/json';
    const body: unknown = json ? JSON.parse(bytes.toString()) : bytes.length ? bytes : null;

    const sent: Received = {
      method: request.method ?? '',
      path: url.pathname.replace(/^\/api\/network\/v1/, ''),
      query: url.searchParams,
      authorization: request.headers.authorization ?? '',
      headers: request.headers,
      body,
    };

    received.push(sent);

    const answer = answerTo(sent);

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
