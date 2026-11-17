import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { addCustomer } from '#/test/fake-core.ts';
import { fakeCoreTokens } from '#/test/session.ts';
import { LIMITS } from '#/public/limits.ts';
import { shop, useWebsiteApi } from './website.ts';

const { at, call, asTraveller } = useWebsiteApi();

let tokenFor: Awaited<ReturnType<typeof fakeCoreTokens>>['customer'];

beforeAll(async () => {
  tokenFor = (await fakeCoreTokens()).customer;
});

const fromAddress = (address: string) =>
  fetch(`${at.base}/tours`, {
    headers: { 'x-api-key': 'tms_not_a_key', 'x-forwarded-for': address },
  });

const statuses = async (requests: (() => Promise<{ status: number }>)[]) => {
  const answers: number[] = [];

  for (let start = 0; start < requests.length; start += 100) {
    const batch = await Promise.all(requests.slice(start, start + 100).map(async (send) => send()));

    answers.push(...batch.map((answer) => answer.status));
  }

  return answers;
};

describe('rate limits', () => {
  it('counts every request from an address before its key is checked, by the address the proxy names', async () => {
    const answers = await statuses(
      Array.from({ length: LIMITS.address + 1 }, () => async () => fromAddress('203.0.113.7')),
    );

    expect(answers.filter((status) => status === 401)).toHaveLength(LIMITS.address);
    expect(answers.at(-1)).toBe(429);
    expect((await fromAddress('203.0.113.8')).status).toBe(401);
  });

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
});
