import { DeliveredEvent } from '@erxes/plugin-sdk';
import { afterAll, beforeAll } from 'vite-plus/test';
import { sql } from 'drizzle-orm';
import { LINK_JOB } from '#/core.ts';
import { db } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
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

/** Where `serveApi` serves the API: `http://127.0.0.1:<port>/api`. */
export const apiBase = () => base;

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
        agentKeyId: null,
        occurredAt: at,
        createdAt: at,
      },
    }),
    token,
  );
};

/** Delivers each job the plugin queued for the organisation once, as core would (`again`: every one again, as a retry); their answers. */
export const runQueuedJobs = async (orgId: string, again = false) => {
  const { rows } = await db.execute<{
    id: number;
    org_id: string;
    name: string;
    payload: Record<string, unknown> | null;
  }>(sql`select id, org_id, name, payload from test_core_jobs order by id`);

  const answers: { name: string; payload: Record<string, unknown>; status: number }[] = [];

  await inOrder(
    rows.filter((row) => row.org_id === orgId && (again || !delivered.has(row.id))),
    async ({ id, name, payload }) => {
      delivered.add(id);

      const { status } = await post(
        `/jobs/${name}`,
        { jobId: `job-${id}`, orgId, name, attempt: 1, payload: payload ?? {} },
        'core',
      );

      answers.push({ name, payload: payload ?? {}, status });
    },
  );

  return answers;
};

const delivered = new Set<number>();

export const runCronJob = (orgId: string, name: string, token = 'core') =>
  post(`/jobs/${name}`, { jobId: `job-${orgId}`, orgId, name, attempt: 1, payload: {} }, token);

export const runLinkJob = (orgId: string, token = 'core') => runCronJob(orgId, LINK_JOB, token);
