import { DeliveredEvent } from '@erxes/plugin-sdk';
import { afterAll, beforeAll } from 'vite-plus/test';
import { LINK_JOB } from '#/core.ts';
import { createApp } from '#/server.ts';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;

export const serveApi = () => {
  beforeAll(async () => {
    const listening = await new Promise<NonNullable<typeof server>>((resolve) => {
      const started = createApp().listen(0, () => resolve(started));
    });

    server = listening;

    const address = listening.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    base = `http://127.0.0.1:${address.port}/api`;
  });

  afterAll(() => {
    server?.close();
  });
};

const post = (path: string, body: unknown, token: string) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const CONTACTS = new Set(['customer', 'company']);

let serial = 0;

export const deliver = (
  orgId: string,
  type: string,
  recordId: string,
  payload: Record<string, unknown> = {},
  token = 'core',
) => {
  serial += 1;

  const at = new Date().toISOString();
  const id = `event-${serial}`;
  const kind = type.split('.')[1] ?? '';
  const contact = CONTACTS.has(kind);

  return post(
    '/events',
    DeliveredEvent.parse({
      id,
      type,
      organizationId: orgId,
      createdAt: at,
      data: {
        id,
        source: 'core',
        type,
        version: 1,
        payload,
        summary: null,
        link: null,
        subjectType: contact ? kind : null,
        subjectId: contact ? recordId : null,
        entityType: kind,
        entityId: recordId,
        actorType: 'user',
        actorId: 'someone',
        occurredAt: at,
        createdAt: at,
      },
    }),
    token,
  );
};

export const runLinkJob = (orgId: string, token = 'core') =>
  post(
    `/jobs/${LINK_JOB}`,
    { jobId: `job-${orgId}`, orgId, name: LINK_JOB, attempt: 1, payload: {} },
    token,
  );
