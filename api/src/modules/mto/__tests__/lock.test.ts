import { ORPCError } from '@orpc/server';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { MTO_PUSH_JOB } from '#/core.ts';
import { runCronJob, serveApi } from '#/test/core-http.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, type MemberPlan, newOrg } from '#/test/helpers.ts';

serveApi();

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

const SELF_HOSTED: MemberPlan = { tier: 'pro', saas: false };
const FREE: MemberPlan = { tier: 'free', saas: true };
const STARTER: MemberPlan = { tier: 'starter', saas: true };

const LOCKED = {
  code: 'MEMBERSHIP_REQUIRED',
  status: 402,
  message: 'Unlock it with an active MTO membership, or a paid TMS plan',
  data: { reason: 'Unlock it with an active MTO membership, or a paid TMS plan' },
};

/** An organisation on `plan`, linked to a fake MTO whose membership has `membershipStatus`. */
const linked = async (plan: MemberPlan, membershipStatus: string) => {
  const orgId = newOrg();
  const mto = await fakeMto();

  servers.push(mto);
  await clientAs(orgId).mto.connect({ code: mto.code });
  mto.state.membershipStatus = membershipStatus;

  return { orgId, mto, client: clientAs(orgId, ALL, `user-${orgId}`, plan) };
};

describe('Tours without an MTO membership', () => {
  it.each([
    ['self-hosted, not a member', SELF_HOSTED, 'pending', false],
    ['erxes.io Free, not a member', FREE, 'pending', true],
    ['erxes.io Free, an active member', FREE, 'active', false],
    ['new.erxes.io Starter, not a member', STARTER, 'pending', true],
    ['new.erxes.io Starter, a lapsed member', STARTER, 'expired', true],
    ['new.erxes.io Starter, an active member', STARTER, 'active', false],
    ['SaaS with no tier, not a member', { tier: null, saas: true }, 'pending', true],
    ['SaaS Plus, not a member', { tier: 'plus', saas: true }, 'pending', false],
    ['SaaS Pro, not a member', { tier: 'pro', saas: true }, 'pending', false],
    ['self-hosted Free, not a member', { tier: 'free', saas: false }, 'pending', false],
    ['self-hosted Starter, not a member', { tier: 'starter', saas: false }, 'pending', false],
  ] satisfies [string, MemberPlan, string, boolean][])(
    'is locked for %s: %s',
    async (_name, plan, membershipStatus, locked) => {
      const { client } = await linked(plan, membershipStatus);

      await expect(client.mto.membership()).resolves.toMatchObject({ locked });

      const tours = await client.tours.list({}).then(
        () => 'opens',
        (error: unknown) => (error instanceof ORPCError ? `${error.status} ${error.code}` : error),
      );

      expect(tours).toBe(locked ? '402 MEMBERSHIP_REQUIRED' : 'opens');
    },
  );

  it.each([
    ['erxes.io Free', FREE],
    ['new.erxes.io Starter', STARTER],
  ])('is locked on %s without a link to MTO', async (_name, plan) => {
    const client = clientAs(newOrg(), ALL, 'owner', plan);

    await expect(client.mto.membership()).resolves.toEqual({
      active: false,
      status: null,
      validUntil: null,
      locked: true,
      connected: false,
    });
    await expect(client.settings.get()).rejects.toMatchObject(LOCKED);
    await expect(
      client.tours.create({ code: 'GOBI', name: 'Gobi', durationDays: 3, currency: 'MNT' }),
    ).rejects.toMatchObject(LOCKED);
  });

  it('still opens MTO, who is signed in, and the counts MTO is sent', async () => {
    const { orgId, client, mto } = await linked(STARTER, 'pending');

    await expect(client.settings.me()).resolves.toMatchObject({ readOnly: false });
    await expect(client.mto.get()).resolves.toMatchObject({ status: 'connected' });
    await expect(client.mto.registration()).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
    await expect(client.mto.sync()).resolves.toMatchObject({ lastError: null });

    const sent = mto.calls().length;

    expect((await runCronJob(orgId, MTO_PUSH_JOB)).status).toBe(204);
    expect(mto.calls().length).toBeGreaterThan(sent);
  });
});
