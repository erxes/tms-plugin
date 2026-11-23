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

  it('slows one customer key down without slowing another', async () => {
    const { org, portalId, departure, key } = await shop(10);

    const other = { key: await tokens().portal(org, portalId, 'other-key') };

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

  it("is in core's API reference, and its answers show no office-only fields", async () => {
    const response = await fetch(`${at.origin}/api/openapi/portal.json`);
    const doc: unknown = await response.json();
    const all = JSON.stringify(doc);

    expect(response.status).toBe(200);
    expect(all).toContain('"name":"x-portal-token"');

    const { paths } = z
      .object({
        paths: z.record(z.string(), z.record(z.string(), z.object({ responses: z.unknown() }))),
      })
      .parse(doc);

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining(['/public/v1/tours/{id}', '/public/v1/bookings/find']),
    );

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
