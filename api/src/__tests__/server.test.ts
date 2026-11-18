import { PLUGIN_SESSION_SCHEME } from '@erxes/core-contract';
import { once } from 'node:events';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { loggerOptions } from '#/logger.ts';
import { createApp } from '#/server.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { fakeCoreTokens } from '#/test/session.ts';

/** The parts of the OpenAPI document these tests read. */
const OpenApiDoc = z.object({
  servers: z.array(z.object({ url: z.string() })),
  paths: z.record(z.string(), z.unknown()),
  security: z.array(z.record(z.string(), z.array(z.string()))),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let sessionToken: Awaited<ReturnType<typeof fakeCoreTokens>>['session'];

beforeAll(async () => {
  sessionToken = (await fakeCoreTokens()).session;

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

const refusal = async (key?: string) => {
  const response = await fetch(`${base}/public/v1/tours`, {
    headers: key ? { 'x-api-key': key } : {},
  });

  const body: unknown = await response.json();

  return { status: response.status, body };
};

describe('server', () => {
  it('answers health checks', async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('refuses procedures without a valid session token', async () => {
    const url = `${base}/api/rpc/items/list`;

    expect((await fetch(url, { method: 'POST' })).status).toBe(401);
    expect(
      (await fetch(url, { method: 'POST', headers: { authorization: 'Bearer forged' } })).status,
    ).toBe(401);
  });

  it('documents its procedures for members, readable from any origin', async () => {
    const response = await fetch(`${base}/api/openapi/member.json`, {
      headers: { origin: 'https://acme.example.com' },
    });

    const doc = OpenApiDoc.parse(await response.json());

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.example.com');
    expect(doc.servers).toEqual([{ url: `${config.publicUrl}/api` }]);
    expect(doc.security).toEqual([{ [PLUGIN_SESSION_SCHEME]: [] }]);
    expect(Object.keys(doc.paths)).toContain('/member/v1/tours/list');
  });

  it('serves the procedures as REST to a member with a session token', async () => {
    const url = `${base}/api/member/v1/tours/list`;
    const token = await sessionToken(newOrg(), 'user-1', [PERMISSIONS.view]);

    expect((await fetch(url, { method: 'POST' })).status).toBe(401);

    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [], nextCursor: null });
  });

  it('says why it refuses a key it knows, and the same for every key it does not', async () => {
    const client = clientAs(newOrg());
    const channel = await client.channels.create({ name: 'Website', kind: 'website' });

    const keyOf = async (name: string, expiresAt: Date | null = null) =>
      client.apiKeys.create({ channelId: channel.id, name, scopes: ['catalog:read'], expiresAt });

    const revoked = await keyOf('Revoked');
    const expired = await keyOf('Expired', new Date(Date.now() + 300));
    const secret = revoked.key.split('.')[2] ?? '';
    const forged = `tmsk.${Buffer.from(newOrg()).toString('base64url')}.${secret}`;
    const unknown = `${revoked.key.slice(0, -secret.length)}${'A'.repeat(secret.length)}`;
    const notValid = { status: 401, body: { message: 'This API key is not valid' } };

    await client.apiKeys.revoke({ id: revoked.id });
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(await refusal()).toMatchObject({
      status: 401,
      body: { message: 'Send the API key in the x-api-key header' },
    });
    expect(await refusal('nonsense')).toMatchObject(notValid);
    expect(await refusal(forged)).toMatchObject(notValid);
    expect(await refusal(unknown)).toMatchObject(notValid);
    expect(await refusal(revoked.key)).toMatchObject({
      status: 401,
      body: { message: 'This API key is revoked' },
    });
    expect(await refusal(expired.key)).toMatchObject({
      status: 401,
      body: { message: 'This API key has expired' },
    });

    const live = await keyOf('Live');

    await client.channels.update({ id: channel.id, active: false });

    expect(await refusal(live.key)).toMatchObject({
      status: 401,
      body: { message: 'This channel is switched off' },
    });
  });

  it('keeps credentials out of its request logs', async () => {
    const lines: string[] = [];
    const log = pino({ ...loggerOptions, level: 'info' }, { write: (line) => lines.push(line) });
    const logged = createApp({ log }).listen(0);

    await once(logged, 'listening');

    const address = logged.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    await fetch(`http://127.0.0.1:${address.port}/health?key=url-secret`, {
      headers: {
        authorization: 'Bearer session-secret',
        cookie: 'sid=cookie-secret',
        'x-api-key': 'key-secret',
      },
    });
    logged.close();

    await vi.waitFor(() => expect(lines.join('')).toContain('request completed'));
    expect(lines.join('')).not.toMatch(/session-secret|cookie-secret|key-secret|url-secret/);
    expect(lines.join('')).toContain('"authorization":"[Redacted]"');
  });

  it("lets web call it from any organisation's address", async () => {
    const response = await fetch(`${base}/api/rpc/tours/list`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://acme.app.erxes.io',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.app.erxes.io');
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
  });
});
