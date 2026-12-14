import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '#/config.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(async () => {
  vi.useRealTimers();
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

/** Past the five minutes TMS keeps MTO's answer. */
const later = () => {
  vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
};

/** An organisation linked to a fake MTO. */
const linked = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();
  const client = clientAs(orgId);

  servers.push(mto);
  await client.mto.connect({ code: mto.code });

  return { orgId, client, mto };
};

const NONE = { active: false, status: null, validUntil: null, locked: false, connected: true };

const PENDING = {
  active: false,
  status: 'pending',
  validUntil: '2027-12-31',
  locked: false,
  connected: true,
};

describe('MTO membership', () => {
  it("answers MTO's membership, asked with the saved code at most every five minutes", async () => {
    const { client, mto } = await linked();

    await expect(client.mto.membership()).resolves.toEqual(PENDING);
    expect(mto.calls().at(-1)).toBe('GET /membership');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    mto.state.membershipStatus = 'active';
    const asked = mto.received.length;

    await expect(client.mto.membership()).resolves.toEqual(PENDING);
    expect(mto.received).toHaveLength(asked);

    later();
    await expect(client.mto.membership()).resolves.toEqual({
      active: true,
      status: 'active',
      validUntil: '2027-12-31',
      locked: false,
      connected: true,
    });

    mto.state.registered = false;
    later();
    await expect(client.mto.membership()).resolves.toEqual(NONE);
  });

  it('asks MTO again once the code changes', async () => {
    const { client, mto } = await linked();

    await expect(client.mto.membership()).resolves.toEqual(PENDING);

    mto.state.membershipStatus = 'active';
    await client.mto.connect({ code: mto.code });

    await expect(client.mto.membership()).resolves.toMatchObject({ active: true });
  });

  it('is not a member without a link, before calling MTO', async () => {
    const { mto } = await linked();
    const before = mto.received.length;

    await expect(clientAs(newOrg()).mto.membership()).resolves.toEqual({
      ...NONE,
      connected: false,
    });
    expect(mto.received).toHaveLength(before);
  });

  it('is not a member once MTO no longer knows the code', async () => {
    const { client, mto } = await linked();

    mto.state.membershipStatus = 'active';
    mto.state.status = 'issued';
    await expect(client.mto.membership()).resolves.toEqual(NONE);

    mto.state.status = 'disconnected';
    later();
    await expect(client.mto.membership()).resolves.toEqual(NONE);
  });

  it("keeps MTO's last answer while MTO does not answer, else not a member", async () => {
    const { client, mto } = await linked();

    mto.state.membershipStatus = 'active';
    await expect(client.mto.membership()).resolves.toMatchObject({ active: true });

    mto.state.down = true;
    later();
    await expect(client.mto.membership()).resolves.toMatchObject({ active: true });

    await mto.close();
    later();
    await expect(client.mto.membership()).resolves.toMatchObject({ active: true });

    const other = await linked();

    other.mto.state.down = true;
    await expect(other.client.mto.membership()).resolves.toEqual(NONE);
  });

  it('asks no MTO address MTO_URLS does not list', async () => {
    const { client, mto } = await linked();
    const before = mto.received.length;

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(client.mto.membership()).resolves.toEqual(NONE);
    expect(mto.received).toHaveLength(before);
  });

  it('answers any member, as the whole of Tours locks on it', async () => {
    const { orgId } = await linked();

    await expect(clientAs(orgId, []).mto.membership()).resolves.toEqual(PENDING);
  });
});
