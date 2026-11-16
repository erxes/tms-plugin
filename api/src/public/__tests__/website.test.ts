import { describe, expect, it } from 'vite-plus/test';
import { LIMITS } from '#/server.ts';
import { shop, useWebsiteApi } from './website.ts';

const { at, call } = useWebsiteApi();

describe('website API', () => {
  it('refuses a key sent anywhere but x-api-key', async () => {
    const { key } = await shop();

    const bearer = await fetch(`${at.base}/tours`, { headers: { authorization: `Bearer ${key}` } });

    expect(bearer.status).toBe(401);
    expect((await call(key, 'GET', '/tours')).status).toBe(200);
  });

  it('slows one key down without slowing another', async () => {
    const { client, channel, departure, key } = await shop(10);

    const other = await client.apiKeys.create({
      channelId: channel.id,
      name: 'Other',
      scopes: ['catalog:read'],
    });

    const quote = { departureId: departure.id, passengers: [{ passengerType: 'adult' }] };

    const quotes = await Promise.all(
      Array.from({ length: LIMITS.changes + 1 }, () => call(key, 'POST', '/quotes', quote)),
    );

    expect(quotes.filter((answer) => answer.status === 429)).toHaveLength(1);
    expect(quotes.find((answer) => answer.status === 429)?.body).toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect((await call(other.key, 'POST', '/quotes', quote)).status).toBe(200);

    const reads = await Promise.all(
      Array.from({ length: LIMITS.calls - LIMITS.changes }, () => call(key, 'GET', '/tours')),
    );

    expect(reads.filter((answer) => answer.status === 429)).toHaveLength(1);
    expect((await call(other.key, 'GET', '/tours')).status).toBe(200);
  });

  it("is in core's API reference, and its catalog shows no internal fields", async () => {
    const response = await fetch(`${at.origin}/api/openapi/website.json`);
    const doc: unknown = await response.json();
    const all = JSON.stringify(doc);

    expect(response.status).toBe(200);
    expect(all).toContain('"name":"x-api-key"');

    const paths = typeof doc === 'object' && doc !== null && 'paths' in doc ? doc.paths : {};

    const catalog = ['/tours', '/tours/{id}', '/departures', '/departures/{id}', '/availability'];

    for (const path of catalog) {
      const shown = JSON.stringify(
        Object.entries(paths ?? {}).find(([route]) => route === `/public/v1${path}`),
      );

      expect(shown).toContain('"get"');

      for (const internal of ['"createdBy"', '"productId"', '"orgId"', '"capacity"', '"cost']) {
        expect(shown).not.toContain(internal);
      }
    }
  });
});
