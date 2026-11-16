import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { createApp } from '#/server.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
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
  const response = await fetch(`${base}/api/v1/tours`, {
    headers: key ? { authorization: `Bearer ${key}` } : {},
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
      body: { message: 'Send an API key as a Bearer token' },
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

  it('lets web call it from the browser', async () => {
    const response = await fetch(`${base}/api/rpc/items/list`, {
      method: 'OPTIONS',
      headers: {
        origin: config.coreUiOrigin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(response.headers.get('access-control-allow-origin')).toBe(config.coreUiOrigin);
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
  });
});
