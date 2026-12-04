import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { MTO_INTEGRATION, PERMISSIONS } from '#/core.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { integrationOf, secretsOf } from '#/test/fake-vault.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

const started = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();

  servers.push(mto);

  return { orgId, client: clientAs(orgId), mto };
};

const tileOf = (orgId: string) => integrationOf(orgId, MTO_INTEGRATION)?.state;

describe('MTO connection', () => {
  it('connects with the code, seals it in the vault and sends the counts at once', async () => {
    const { orgId, client, mto } = await started();

    const link = await client.mto.connect({ code: mto.code });

    expect(link).toMatchObject({
      memberName: mto.memberName,
      status: 'connected',
      lastError: null,
    });
    expect(link.lastPushedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(link)).not.toContain(mto.code);
    expect(link).not.toHaveProperty('secretId');
    expect(secretsOf(orgId)).toEqual([mto.code]);
    expect(mto.calls()).toEqual(['POST /connect', 'PUT /stats']);
    expect(mto.received.every(({ authorization }) => authorization === `Bearer ${mto.code}`)).toBe(
      true,
    );
    expect(mto.received[0]?.body).toEqual({
      member: { source: 'tms', sourceOrgId: orgId, name: '' },
    });
    expect(mto.stats()[0]?.months).toHaveLength(13);
    expect(tileOf(orgId)).toBe('connected');
    await expect(client.mto.get()).resolves.toMatchObject({ memberName: mto.memberName });
  });

  it('saves nothing when MTO refuses the code or does not answer', async () => {
    const { orgId, client, mto } = await started();

    await expect(client.mto.connect({ code: mto.wrongCode })).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      message: 'MTO does not know this code: ask MTO for a new one',
      data: { code: 'INVALID_CODE' },
    });
    await expect(client.mto.connect({ code: 'edn1_abc.def' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    await mto.close();

    await expect(client.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'MTO_UNREACHABLE',
    });
    await expect(client.mto.get()).resolves.toBeNull();
    expect(secretsOf(orgId)).toEqual([]);
  });

  it('refuses a code another organisation already uses', async () => {
    const { client, mto } = await started();

    await client.mto.connect({ code: mto.code });

    await expect(clientAs(newOrg()).mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'WRONG_ORGANIZATION' },
    });
  });

  it('refuses an MTO address MTO_URLS does not list, before calling it', async () => {
    const { orgId, client, mto } = await started();

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(client.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'UNTRUSTED_NETWORK',
    });
    expect(mto.received).toEqual([]);
    expect(secretsOf(orgId)).toEqual([]);
  });

  it('replaces the code: the new one is sealed and the old one deleted', async () => {
    const { orgId, client, mto } = await started();
    const next = await fakeMto();

    servers.push(next);
    await client.mto.connect({ code: mto.code });
    await client.mto.connect({ code: next.code });

    expect(secretsOf(orgId)).toEqual([next.code]);
    expect(next.calls()).toEqual(['POST /connect', 'PUT /stats']);
  });

  it('removes: disconnects, deletes the code and reports not set up', async () => {
    const { orgId, client, mto } = await started();

    await client.mto.connect({ code: mto.code });

    await expect(client.mto.remove()).resolves.toEqual({ ok: true });
    expect(mto.calls().at(-1)).toBe('POST /disconnect');
    expect(secretsOf(orgId)).toEqual([]);
    await expect(client.mto.get()).resolves.toBeNull();
    expect(tileOf(orgId)).toBe('not-set-up');
    await expect(client.mto.sync()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
    await expect(client.mto.remove()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
  });

  it('removes even when MTO does not answer', async () => {
    const { orgId, client, mto } = await started();

    await client.mto.connect({ code: mto.code });
    mto.state.down = true;

    await expect(client.mto.remove()).resolves.toEqual({ ok: true });
    expect(secretsOf(orgId)).toEqual([]);
    await expect(client.mto.get()).resolves.toBeNull();
  });

  it('shows each organisation only its own link and refuses members without the permission', async () => {
    const { client, mto } = await started();

    await client.mto.connect({ code: mto.code });

    await expect(clientAs(newOrg()).mto.get()).resolves.toBeNull();

    const staff = clientAs(newOrg(), [PERMISSIONS.view, PERMISSIONS.bookingManage]);

    await expect(staff.mto.get()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(staff.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
