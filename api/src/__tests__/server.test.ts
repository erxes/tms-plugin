import { PLUGIN_SESSION_SCHEME } from '@erxes/core-contract';
import { once } from 'node:events';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { loggerOptions } from '#/logger.ts';
import { createApp } from '#/server.ts';
import { fakeMto } from '#/test/fake-mto.ts';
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
let portalToken: Awaited<ReturnType<typeof fakeCoreTokens>>['portal'];

beforeAll(async () => {
  ({ session: sessionToken, portal: portalToken } = await fakeCoreTokens());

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

const refusal = async (token?: string) => {
  const response = await fetch(`${base}/portal/v1/tours`, {
    headers: token ? { 'x-portal-token': token } : {},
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

  it.each(['free', 'starter'] as const)(
    'refuses a locked company on %s all but MTO, with the reason',
    async (tier) => {
      const token = await sessionToken(newOrg(), 'user-1', [PERMISSIONS.view], {
        tier,
        saas: true,
      });

      const post = async (path: string, body: unknown) =>
        fetch(`${base}/api/member/v1/${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });

      const tours = await post('tours/list', {});

      expect(tours.status).toBe(402);
      expect(await tours.json()).toMatchObject({
        code: 'MEMBERSHIP_REQUIRED',
        message: 'Unlock it with an active MTO membership, or a paid TMS plan',
      });

      const membership = await post('mto/membership', {});

      expect(membership.status).toBe(200);
      expect(await membership.json()).toMatchObject({ active: false, locked: true });
    },
  );

  it('takes a registration file as multipart and sends MTO its bytes and name', async () => {
    const orgId = newOrg();
    const mto = await fakeMto();

    await clientAs(orgId).mto.connect({ code: mto.code });

    const token = await sessionToken(orgId, 'user-1', [PERMISSIONS.mtoRegister]);
    const form = new FormData();

    form.append(
      'file',
      new File(['%PDF-1.7'], 'Тусгай зөвшөөрөл.pdf', { type: 'application/pdf' }),
    );

    const response = await fetch(`${base}/api/member/v1/mto/uploadFile`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ name: 'Тусгай зөвшөөрөл.pdf' });

    const sent = mto.received.at(-1);

    expect(sent?.headers['content-type']).toBe('application/pdf');
    expect(sent?.headers['x-mto-filename']).toBe(encodeURIComponent('Тусгай зөвшөөрөл.pdf'));
    expect(String(sent?.body)).toBe('%PDF-1.7');
    await mto.close();
  });

  it("says why it refuses a portal's token", async () => {
    const org = newOrg();
    const client = clientAs(org);

    const channel = await client.channels.create({
      name: 'Website',
      kind: 'website',
      portal: { kind: 'new', name: 'Website', origins: [] },
    });

    const portalId = channel.portalId ?? '';

    const notValid = {
      status: 401,
      body: { code: 'UNAUTHORIZED', message: 'Invalid portal token' },
    };

    expect(await refusal()).toMatchObject({
      status: 401,
      body: { code: 'UNAUTHORIZED', message: 'Portal token required' },
    });
    expect(await refusal('nonsense')).toMatchObject(notValid);
    expect(await refusal(await portalToken(org, portalId, 'expired-key', '-1m'))).toMatchObject(
      notValid,
    );
    expect(await refusal(await portalToken(org, 'another-portal'))).toMatchObject({
      status: 401,
      body: { message: 'No Tours channel runs this portal' },
    });
    expect(await refusal(await portalToken(newOrg(), portalId))).toMatchObject({
      status: 401,
      body: { message: 'No Tours channel runs this portal' },
    });

    await client.channels.update({ id: channel.id, active: false });

    expect(await refusal(await portalToken(org, portalId))).toMatchObject({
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
        'x-portal-token': 'key-secret',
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
