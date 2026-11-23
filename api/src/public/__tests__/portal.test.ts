import { CUSTOMER_TOKEN_SCHEME, PORTAL_TOKEN_SCHEME } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { LIMITS } from '#/public/http.ts';
import { shop, tokens, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();

describe('website API on a portal', () => {
  it('refuses a portal token sent anywhere but X-Portal-Token', async () => {
    const { key } = await shop();

    const bearer = await fetch(`${at.base}/tours`, { headers: { authorization: `Bearer ${key}` } });

    expect(bearer.status).toBe(401);
    expect((await call(key, 'GET', '/tours')).status).toBe(200);
  });

  it('slows one visitor down without slowing another', async () => {
    const { departure, key } = await shop(10);
    const quote = { departureId: departure.id, passengers: [{ passengerType: 'adult' }] };

    /** The same server, calling for a visitor it names. */
    const forVisitor = (method: string, path: string, body?: unknown) =>
      fetch(`${at.base}${path}`, {
        method,
        headers: {
          'x-portal-token': key,
          'x-visitor-ip': '203.0.113.9',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const quotes = await Promise.all(
      Array.from({ length: LIMITS.changes + 1 }, () => call(key, 'POST', '/quotes', quote)),
    );

    expect(quotes.filter((answer) => answer.status === 429)).toHaveLength(1);
    expect(quotes.find((answer) => answer.status === 429)?.body).toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect((await forVisitor('POST', '/quotes', quote)).status).toBe(200);

    const reads = await Promise.all(
      Array.from({ length: LIMITS.calls - LIMITS.changes }, () => call(key, 'GET', '/tours')),
    );

    expect(reads.filter((answer) => answer.status === 429)).toHaveLength(1);
    expect((await forVisitor('GET', '/tours')).status).toBe(200);
  });

  it('serves web and mobile apps with a publishable key, and a secret key only to servers', async () => {
    const { org, portalId, client, channel, key } = await shop();
    const site = 'https://acme.tours.example.com';

    await client.channels.update({ id: channel.id, origins: [site] });

    const published = await tokens().portal(org, portalId, 'key-1', '15m', {
      kind: 'publishable',
      origin: site,
    });

    const ask = (headers: Record<string, string>, path = '/tours') =>
      fetch(`${at.base}${path}`, { headers });

    const fromSite = await ask({ 'x-portal-token': published, origin: site });

    expect(fromSite.status).toBe(200);
    expect(fromSite.headers.get('access-control-allow-origin')).toBe(site);
    expect(
      (await ask({ 'x-portal-token': published, origin: 'https://evil.example.com' })).status,
    ).toBe(403);
    // A secret key's token never works from a browser.
    expect((await ask({ 'x-portal-token': key, origin: site })).status).toBe(403);
    // A mobile app: the publishable key's token, no origin.
    const app = await tokens().portal(org, portalId, 'key-2', '15m', { kind: 'publishable' });

    expect((await ask({ 'x-portal-token': app })).status).toBe(200);
    // The traveller's own routes need their token too.
    expect((await ask({ 'x-portal-token': app }, '/me/bookings')).status).toBe(401);
    // The old address answers the same while sites move.
    expect(
      (await fetch(`${at.origin}/public/v1/tours`, { headers: { 'x-portal-token': key } })).status,
    ).toBe(200);
  });

  it("is in core's API reference, and its answers show no office-only fields", async () => {
    const response = await fetch(`${at.origin}/api/openapi/portal.json`);
    const doc: unknown = await response.json();
    const all = JSON.stringify(doc);

    expect(response.status).toBe(200);
    expect(all).toContain('"name":"x-portal-token"');

    const { paths } = z
      .object({
        paths: z.record(
          z.string(),
          z.record(
            z.string(),
            z.object({ responses: z.unknown(), security: z.unknown().optional() }),
          ),
        ),
      })
      .parse(doc);

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/portal/v1/tours/{id}',
        '/portal/v1/bookings/find',
        '/portal/v1/me',
        '/portal/v1/me/bookings',
        '/portal/v1/me/bookings/{number}',
        '/portal/v1/me/bookings/{number}/payments',
      ]),
    );
    expect(paths['/portal/v1/me/bookings']?.get?.security).toEqual([
      { [PORTAL_TOKEN_SCHEME]: [], [CUSTOMER_TOKEN_SCHEME]: [] },
    ]);
    expect((await fetch(`${at.origin}/api/openapi/customer.json`)).status).toBe(404);

    const answers = JSON.stringify(
      Object.values(paths).flatMap((operations) =>
        Object.values(operations).map((operation) => operation.responses),
      ),
    );

    for (const internal of [
      '"createdBy"',
      '"productId"',
      '"orgId"',
      '"capacity"',
      '"cost',
      '"notes"',
      '"agentName"',
      '"invoiceId"',
      '"idempotencyKey"',
      '"supplierId"',
    ]) {
      expect(answers).not.toContain(internal);
    }
  });
});
