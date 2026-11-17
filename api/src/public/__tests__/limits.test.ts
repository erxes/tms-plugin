import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { rateLimits } from '#/db/schema/rateLimits.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { fakeCoreTokens } from '#/test/session.ts';
import { LIMITS } from '#/public/limits.ts';
import { inBatches, shop, useWebsiteApi } from './website.ts';

const { at, call, asTraveller } = useWebsiteApi();

let tokenFor: Awaited<ReturnType<typeof fakeCoreTokens>>['customer'];

beforeAll(async () => {
  tokenFor = (await fakeCoreTokens()).customer;
});

/** A guess at the key: it names the organisation, as a real key does, with a made-up secret. */
const guessFor = (key: string) => `${key.slice(0, key.lastIndexOf('.'))}.guessed`;

const fromAddress = (key: string, address: string) =>
  fetch(`${at.base}/tours`, { headers: { 'x-api-key': key, 'x-forwarded-for': address } });

const statuses = async (requests: (() => Promise<{ status: number }>)[]) =>
  (await inBatches(requests)).map((answer) => answer.status);

/** The organisation's counted keys. */
const keys = async (orgId: string) =>
  withOrg(orgId, async (tx) =>
    (await tx.select({ key: rateLimits.key }).from(rateLimits)).map((row) => row.key).toSorted(),
  );

describe('rate limits', () => {
  // 3001 requests: more than the default 5 seconds while every test file runs at once.
  it(
    'counts an address before its key is looked up, by the address the proxy names',
    { timeout: 20_000 },
    async () => {
      const { key } = await shop(10);
      const guess = guessFor(key);

      const answers = await statuses(
        Array.from(
          { length: LIMITS.address + 1 },
          () => async () => fromAddress(guess, '203.0.113.7'),
        ),
      );

      expect(answers.filter((status) => status === 401)).toHaveLength(LIMITS.address);
      expect(answers.at(-1)).toBe(429);
      expect((await fromAddress(key, '203.0.113.7')).status).toBe(429);
      expect((await fromAddress(key, '203.0.113.8')).status).toBe(200);
    },
  );

  it('slows one signed-in traveller down without slowing the website for anyone else', async () => {
    const { org, departure, key } = await shop(10);
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.mn' });
    const token = await tokenFor(org, customer.id);
    const quote = { departureId: departure.id, passengers: [{ passengerType: 'adult' }] };

    const quotes = await statuses(
      Array.from(
        { length: LIMITS.travellerChanges + 1 },
        () => async () => call(key, 'POST', '/quotes', quote, token),
      ),
    );

    expect(quotes.filter((status) => status === 429)).toHaveLength(1);
    expect((await call(key, 'POST', '/quotes', quote)).status).toBe(200);
    // The same count covers the traveller on the customer API.
    expect((await asTraveller(token, 'POST', '/bookings/TB-1/payments', {})).status).toBe(429);
    expect((await asTraveller(token, 'GET', '/bookings')).status).toBe(200);
  });

  it('keeps each organisation’s counts to itself, and the hourly job deletes ended windows', async () => {
    const first = await shop(10);
    const second = await shop(10);

    expect((await call(first.key, 'GET', '/tours')).status).toBe(200);
    expect((await call(second.key, 'GET', '/tours')).status).toBe(200);

    expect(await keys(first.org)).toEqual([
      expect.stringMatching(/^address:/),
      `key:${first.keyId}`,
    ]);

    await withOrg(first.org, (tx) =>
      tx.update(rateLimits).set({ windowEnds: sql`now() - interval '1 second'` }),
    );

    const swept = await fetch(`${at.origin}/api/jobs/limits.sweep`, {
      method: 'POST',
      headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
      body: JSON.stringify({
        jobId: 'job-1',
        orgId: first.org,
        name: 'limits.sweep',
        attempt: 1,
        payload: {},
      }),
    });

    expect(swept.status).toBe(204);
    expect(await keys(first.org)).toEqual([]);
    expect(await keys(second.org)).toEqual([
      expect.stringMatching(/^address:/),
      `key:${second.keyId}`,
    ]);
  });
});
