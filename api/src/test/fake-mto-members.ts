import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { RegistrationBody } from '#/modules/mto/protocol.ts';
import { type JobsState, jobsAnswer } from './fake-mto-jobs.ts';

export interface Received {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string;
  headers: IncomingMessage['headers'];
  body: unknown;
}

export interface Answer {
  status: number;
  body?: unknown;
}

export interface MtoState extends JobsState {
  status: 'issued' | 'connected' | 'disconnected';
  down: boolean;
  sourceOrgId: string | null;
  lastSentAt: string | null;
  expectedOrgId: string | null;
  registered: boolean;
  registrationStatus: 'draft' | 'submitted';
  answers: Record<string, unknown>;
  branchIds: string[];
  renewalDue: boolean;
  renewalAnswers: Record<string, unknown> | null;
  membershipStatus: string | null;
  validUntil: string | null;
}

export const MEMBER_NAME = 'Говийн аялал ХХК';

export const notConnected = {
  status: 409,
  body: { code: 'NOT_CONNECTED', message: 'Connect first' },
};

const noRegistration = {
  status: 404,
  body: { code: 'NO_REGISTRATION', message: 'Not registered' },
};

const FORM = {
  tabs: [
    {
      key: 'general',
      title: 'General',
      groups: [
        {
          key: 'company',
          title: 'Company',
          repeat: false,
          fields: [
            { key: 'companyPhone', kind: 'text', label: 'Phone', required: true },
            { key: 'license', kind: 'file', label: 'License', required: false },
          ],
        },
      ],
    },
  ],
};

const registrationPage = (state: MtoState, query: URLSearchParams): Answer => {
  const language = query.get('language') ?? 'mn';

  if (!['mn', 'en'].includes(language)) {
    return { status: 400, body: { code: 'INVALID_QUERY', message: 'Bad language' } };
  }

  return {
    status: 200,
    body: {
      registration: {
        id: 'registration-1',
        membershipTypeId: 'travel_agency',
        companyName: MEMBER_NAME,
        status: state.registrationStatus,
        createdAt: '2026-12-01T00:00:00.000Z',
        answers: state.answers,
        branchIds: state.branchIds,
        renewalAnswers: state.renewalAnswers,
        renewalSubmittedAt: null,
        fileNames: {},
      },
      review:
        state.registrationStatus === 'draft'
          ? null
          : {
              status: state.membershipStatus === 'active' ? 'active' : 'admin_pending',
              paymentStatus: 'unpaid',
              joiningFee: 300_000,
              renewalFee: null,
              membershipValidUntil: null,
              rejectionReason: null,
              renewalForm: state.renewalDue ? 'due' : null,
              payment: null,
            },
      form: {
        ...FORM,
        tabs: FORM.tabs.map((tab) => ({ ...tab, title: `${tab.title} (${language})` })),
      },
      renewalForm: state.renewalDue ? FORM : null,
      branches: [{ id: 'branch-1', name: 'Gobi branch' }],
      locations: { capital: 'Улаанбаатар', aimags: ['Өмнөговь'], districts: {} },
      fee: { joining: 300_000, annual: 400_000, oneTime: false },
      bank: { bank: 'Khan Bank', accountNumber: '5000', iban: 'MN00', accountName: 'MTO' },
    },
  };
};

const sentAnswer = (state: MtoState) => ({
  status: 200,
  body: { registration: { id: 'registration-1', status: state.registrationStatus } },
});

const submitted = (state: MtoState, body: unknown, renewal: boolean): Answer => {
  const parsed = RegistrationBody.safeParse(body);
  const code = renewal ? 'INVALID_RENEWAL' : 'INVALID_REGISTRATION';

  if (!parsed.success) return { status: 400, body: { code, message: 'Bad body', issues: [] } };

  if (renewal ? !state.renewalDue : state.registrationStatus === 'submitted') {
    return { status: 409, body: { code: 'CONFLICT', message: 'Already submitted' } };
  }

  if (renewal) {
    state.renewalAnswers = parsed.data.answers;
    state.renewalDue = false;
  } else {
    state.answers = parsed.data.answers;
    state.branchIds = parsed.data.branchIds ?? state.branchIds;
    state.registrationStatus = 'submitted';
  }

  return sentAnswer(state);
};

const uploaded = (headers: IncomingMessage['headers'], body: unknown): Answer => {
  const name = decodeURIComponent(String(headers['x-mto-filename'] ?? ''));

  if (!name || !Buffer.isBuffer(body) || body.length === 0) {
    return { status: 400, body: { code: 'BAD_REQUEST', message: 'Send a file' } };
  }

  return { status: 200, body: { key: `/core/v1/files/${randomUUID()}/download`, name } };
};

const MEMBER_PATH = /^\/(registration|my-jobs)(\/|$)/;

export const memberAnswer = (state: MtoState, request: Omit<Received, 'authorization'>) => {
  const { method, path, query, headers, body } = request;

  if (!MEMBER_PATH.test(path)) return undefined;

  if (state.status !== 'connected') return notConnected;

  if (method === 'POST' && path === '/registration') {
    state.registered = true;

    return registrationPage(state, query);
  }

  if (!state.registered) return noRegistration;

  if (method === 'GET' && path === '/registration') return registrationPage(state, query);

  if (method === 'PATCH' && path === '/registration') return submitted(state, body, false);

  if (method === 'PUT' && path === '/registration/renewal') return submitted(state, body, true);

  if (method === 'POST' && path === '/registration/files') return uploaded(headers, body);

  if (path.startsWith('/registration')) return undefined;

  if (state.membershipStatus !== 'active') {
    return { status: 403, body: { code: 'NOT_A_MEMBER', message: 'Not an active member' } };
  }

  return jobsAnswer(state, request, MEMBER_NAME);
};
