import { afterAll, beforeAll } from 'vite-plus/test';
import type { ApiScope } from '#/db/schema/distribution.ts';
import type { Plan } from '#/public/caller.ts';
import { createApp } from '#/server.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const ALL_SCOPES: ApiScope[] = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
];

export interface Answer {
  status: number;
  body: Record<string, unknown>;
}

export const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Sends the requests 100 at a time, as a busy client would, and keeps their answers in order. */
export const inBatches = async <T>(requests: (() => Promise<T>)[]) => {
  const answers: T[] = [];

  for (let start = 0; start < requests.length; start += 100) {
    answers.push(
      ...(await Promise.all(requests.slice(start, start + 100).map(async (send) => send()))),
    );
  }

  return answers;
};

export const channelWithKey = async (client: Client, name: string, scopes = ALL_SCOPES) => {
  const channel = await client.channels.create({ name, kind: 'website', commissionPercent: 5 });
  const { key, id } = await client.apiKeys.create({ channelId: channel.id, name, scopes });

  return { channel, key, keyId: id };
};

const send = async (
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<Answer> => {
  const response = await fetch(url, {
    method,
    headers: { ...headers, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const parsed: unknown = await response.json().catch(() => ({}));

  return {
    status: response.status,
    body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {},
  };
};

export const useWebsiteApi = () => {
  const plans = new Map<string, Plan>();
  const at = { origin: '', base: '' };
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeAll(async () => {
    const app = createApp({
      planOf: async (orgId) => plans.get(orgId) ?? { tier: 'pro', access: 'full' },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });

    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    at.origin = `http://127.0.0.1:${address.port}`;
    at.base = `${at.origin}/public/v1`;
  });

  afterAll(() => {
    server.close();
  });

  const call = async (key: string, method: string, path: string, body?: unknown, token?: string) =>
    send(
      `${at.base}${path}`,
      method,
      token ? { 'x-api-key': key, authorization: `Bearer ${token}` } : { 'x-api-key': key },
      body,
    );

  /** The customer API, as the traveller with this token. */
  const asTraveller = async (token: string, method: string, path: string, body?: unknown) =>
    send(`${at.origin}/customer${path}`, method, { authorization: `Bearer ${token}` }, body);

  const book = async (key: string, departureId: string, seats = 2, token?: string) =>
    call(
      key,
      'POST',
      '/bookings',
      {
        departureId,
        contactName: 'Bat',
        contactEmail: 'Bat@Example.mn',
        notes: 'From the website',
        passengers: Array.from({ length: seats }, (_, n) => ({
          firstName: `Guest ${n}`,
          documentNumber: `PASS-${n}`,
          birthDate: '1990-01-01',
        })),
      },
      token,
    );

  return { at, plans, call, asTraveller, book };
};

export const shop = async (capacity = 10, allocation: number | null = null) => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour, departure } = await openDeparture(client, capacity);
  const { channel, key, keyId } = await channelWithKey(client, 'Website');

  await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation });

  return { org, client, tour, departure, channel, key, keyId };
};
