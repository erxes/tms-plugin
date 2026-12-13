import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

/** An organisation linked to a fake MTO. */
const linked = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();
  const client = clientAs(orgId);

  servers.push(mto);
  await client.mto.connect({ code: mto.code });

  return { orgId, client, mto };
};

describe('MTO membership', () => {
  it("answers MTO's membership, asked with the saved code", async () => {
    const { client, mto } = await linked();

    await expect(client.mto.membership()).resolves.toEqual({
      active: false,
      status: 'pending',
      validUntil: '2027-12-31',
    });
    expect(mto.calls().at(-1)).toBe('GET /membership');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    mto.state.membershipStatus = 'active';
    await expect(client.mto.membership()).resolves.toEqual({
      active: true,
      status: 'active',
      validUntil: '2027-12-31',
    });

    mto.state.registered = false;
    await expect(client.mto.membership()).resolves.toEqual({
      active: false,
      status: null,
      validUntil: null,
    });
  });

  it('refuses before calling MTO when the organisation has no link', async () => {
    const { mto } = await linked();
    const before = mto.received.length;

    await expect(clientAs(newOrg()).mto.membership()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
    expect(mto.received).toHaveLength(before);
  });

  it("maps MTO's refusals", async () => {
    const { client, mto } = await linked();

    mto.state.status = 'issued';
    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });

    mto.state.status = 'disconnected';
    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'INVALID_CODE' });

    mto.state.status = 'connected';
    mto.state.down = true;
    await expect(client.mto.membership()).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'DOWN' },
    });

    await mto.close();
    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'MTO_UNREACHABLE' });
  });

  it('refuses an MTO address MTO_URLS does not list, before calling it', async () => {
    const { client, mto } = await linked();
    const before = mto.received.length;

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'UNTRUSTED_NETWORK' });
    expect(mto.received).toHaveLength(before);
  });

  it('needs the MTO registration permission', async () => {
    const { orgId, mto } = await linked();
    const before = mto.received.length;

    const settings = clientAs(
      orgId,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegister),
    );

    await expect(settings.mto.membership()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mto.received).toHaveLength(before);

    await expect(clientAs(orgId, [PERMISSIONS.mtoRegister]).mto.membership()).resolves.toEqual({
      active: false,
      status: 'pending',
      validUntil: '2027-12-31',
    });
  });
});
