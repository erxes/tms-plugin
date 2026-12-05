import { afterEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { apiBase, serveApi } from '#/test/core-http.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { secretsOf, setVaultGranted } from '#/test/fake-vault.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

serveApi();

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

/** An MTO whose code is for `orgId`, as MTO makes one with a workspace. */
const expecting = async (orgId: string | null) => {
  const mto = await fakeMto();

  mto.state.expectedOrgId = orgId;
  servers.push(mto);

  return mto;
};

const provision = async (body: Record<string, unknown>) => {
  const response = await fetch(`${apiBase()}/mto-in/v1/provision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    status: response.status,
    body: z.record(z.string(), z.unknown()).parse(await response.json()),
  };
};

describe('provisioning from MTO', () => {
  it('connects with the code, sends the counts, and takes the same code again', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);
    const body = { orgId, code: mto.code, member: { name: 'Говийн аялал ХХК' } };

    await expect(provision(body)).resolves.toEqual({ status: 202, body: { accepted: true } });

    const client = clientAs(orgId);

    await expect(client.mto.get()).resolves.toMatchObject({
      memberName: mto.memberName,
      status: 'connected',
      connectedBy: 'mto:provision',
      lastError: null,
    });
    expect(mto.calls()).toEqual(['GET /status', 'POST /connect', 'PUT /stats']);
    expect(mto.received[1]?.body).toEqual({
      member: { source: 'tms', sourceOrgId: orgId, name: 'Говийн аялал ХХК' },
    });
    expect(secretsOf(orgId)).toEqual([mto.code]);

    await expect(provision(body)).resolves.toEqual({ status: 202, body: { accepted: true } });
    expect(secretsOf(orgId)).toEqual([mto.code]);
    await expect(client.mto.get()).resolves.toMatchObject({ status: 'connected' });
  });

  it('refuses an MTO address MTO_URLS does not list, before calling it', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'UNTRUSTED_MTO' },
    });
    expect(mto.received).toEqual([]);
    expect(secretsOf(orgId)).toEqual([]);
  });

  it('refuses a code for another organisation, one made by hand and one MTO does not know', async () => {
    const orgId = newOrg();
    const other = await expecting('someone-else');
    const byHand = await expecting(null);

    await expect(provision({ orgId, code: other.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'WRONG_ORGANIZATION' },
    });
    await expect(provision({ orgId, code: byHand.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'WRONG_ORGANIZATION' },
    });
    await expect(provision({ orgId, code: other.wrongCode })).resolves.toMatchObject({
      status: 401,
      body: { code: 'INVALID_CODE' },
    });
    await expect(provision({ orgId, code: 'mto1_nope' })).resolves.toMatchObject({
      status: 401,
      body: { code: 'INVALID_CODE' },
    });
    expect(other.calls()).toEqual(['GET /status', 'GET /status']);
    await expect(clientAs(orgId).mto.get()).resolves.toBeNull();
    expect(secretsOf(orgId)).toEqual([]);
  });

  it('answers MTO_UNREACHABLE when MTO does not answer', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    await mto.close();

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 502,
      body: { code: 'MTO_UNREACHABLE' },
    });
  });

  it('refuses an organisation linked with another code', async () => {
    const orgId = newOrg();
    const first = await expecting(null);
    const second = await expecting(orgId);

    await clientAs(orgId).mto.connect({ code: first.code });

    await expect(provision({ orgId, code: second.code })).resolves.toMatchObject({
      status: 409,
      body: { code: 'ALREADY_LINKED' },
    });
    expect(second.calls()).toEqual(['GET /status']);
    expect(secretsOf(orgId)).toEqual([first.code]);
  });

  it('answers NOT_READY until the vault scope is granted, then connects', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    setVaultGranted(orgId, false);

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 409,
      body: { code: 'NOT_READY' },
    });
    await expect(clientAs(orgId).mto.get()).resolves.toBeNull();

    setVaultGranted(orgId, true);

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({ status: 202 });
    await expect(clientAs(orgId).mto.get()).resolves.toMatchObject({ status: 'connected' });
  });
});
