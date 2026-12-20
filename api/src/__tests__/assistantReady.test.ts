import {
  PEOPLE_ONLY_EXTENSION,
  PERMISSIONS_EXTENSION,
  READS_EXTENSION,
} from '@erxes/core-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { createApp } from '#/server.ts';
import { clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';
import { fakeCoreTokens } from '#/test/session.ts';

const Operation = z.object({
  operationId: z.string(),
  summary: z.string().optional(),
  [READS_EXTENSION]: z.literal(true).optional(),
  [PERMISSIONS_EXTENSION]: z.array(z.string()).optional(),
  [PEOPLE_ONLY_EXTENSION]: z.literal(true).optional(),
});

const MemberDoc = z.object({
  paths: z.record(z.string(), z.object({ post: Operation.optional(), get: Operation.optional() })),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let sessionToken: Awaited<ReturnType<typeof fakeCoreTokens>>['session'];

beforeAll(async () => {
  ({ session: sessionToken } = await fakeCoreTokens());

  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

const operations = async () => {
  const doc = MemberDoc.parse(await (await fetch(`${base}/api/openapi/member.json`)).json());

  return Object.values(doc.paths).flatMap((item) => [item.post, item.get].filter((op) => !!op));
};

const operation = async (id: string) => (await operations()).find((op) => op.operationId === id);

describe('the assistant calls the member routes', () => {
  it('lists assignments in a window sent as JSON date-times', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);
    const guide = await client.resources.create({ type: 'guide', name: 'Saraa' });

    await client.assignments.assign({ departureId: departure.id, resourceId: guide.id });

    const token = await sessionToken(org, 'user-1', [PERMISSIONS.view]);

    const list = async (from: string, to: string) => {
      const response = await fetch(`${base}/api/member/v1/assignments/list`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: `${from}T00:00:00Z`, to: `${to}T00:00:00Z` }),
      });

      return { status: response.status, body: z.array(z.unknown()).parse(await response.json()) };
    };

    expect(await list(daysFromNow(28), daysFromNow(40))).toMatchObject({
      status: 200,
      body: [{ resourceId: guide.id, departureId: departure.id }],
    });
    expect(await list(daysFromNow(1), daysFromNow(5))).toEqual({ status: 200, body: [] });
  });

  it('runs a list as a read and a booking as a write, each with its permission', async () => {
    expect(await operation('assignments.list')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.view],
    });

    expect(await operation('bookings.create')).toMatchObject({
      [PERMISSIONS_EXTENSION]: [PERMISSIONS.bookingManage],
    });
    expect((await operation('bookings.create'))?.[READS_EXTENSION]).toBeUndefined();
  });

  it('says what every route does', async () => {
    const unsaid = (await operations())
      .filter((op) => !op.summary?.trim())
      .map((op) => op.operationId);

    expect(unsaid).toEqual([]);
  });

  it('leaves the routes that hand out a secret code to people', async () => {
    const forPeople = (await operations())
      .filter((op) => op[PEOPLE_ONLY_EXTENSION])
      .map((op) => op.operationId)
      .toSorted();

    expect(forPeople).toEqual(['bookings.issueRecovery', 'mto.connect']);
  });
});
