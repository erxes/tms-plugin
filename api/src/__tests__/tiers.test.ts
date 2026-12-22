import { describe, expect, it } from 'vite-plus/test';
import { serveApi } from '#/test/core-http.ts';
import { ALL, clientAs, type MemberPlan, newOrg } from '#/test/helpers.ts';

serveApi();

/** A client of a new organisation on `plan`. */
const onPlan = (plan: MemberPlan) => {
  const orgId = newOrg();

  return clientAs(orgId, ALL, `user-${orgId}`, plan);
};

const needs = (plan: 'Plus' | 'Pro') => ({
  code: 'PLAN_REQUIRED',
  status: 402,
  message: `This needs the ${plan} plan of TMS`,
  data: { tier: plan.toLowerCase() },
});

const channelLimit = (current: 'Free' | 'Starter' | 'Plus', max: number, plan: 'Plus' | 'Pro') => ({
  code: 'PLAN_LIMIT',
  status: 402,
  message: `Your ${current} plan holds ${max} active sales ${max === 1 ? 'channel' : 'channels'}: buy ${plan} for more`,
  data: { max, current: current.toLowerCase(), tier: plan.toLowerCase() },
});

const YEAR = { from: '2026-01-01', to: '2026-12-31' };

const tour = (name: string) => ({ name, durationDays: 1, currency: 'MNT' });

describe('TMS plans', () => {
  it('keeps Plus and Pro features from Starter and Free', async () => {
    for (const tier of ['starter', 'free'] as const) {
      const client = onPlan({ tier, saas: true });

      await expect(client.tours.list({})).resolves.toMatchObject({ items: [] });
      await expect(client.resources.list({})).rejects.toMatchObject(needs('Plus'));
      await expect(client.addonLibrary.list({})).rejects.toMatchObject(needs('Plus'));
      await expect(client.reports.profitability(YEAR)).rejects.toMatchObject(needs('Pro'));

      const me = await client.settings.me();

      expect(me.outOfPlan).toEqual({
        readiness: 'plus',
        resources: 'plus',
        suppliers: 'plus',
        addons: 'plus',
        schedules: 'plus',
        costs: 'pro',
        listings: 'pro',
      });
      expect(me.permissions).not.toContain('tms.cost.view');
      expect(me.permissions).not.toContain('tms.supplier.manage');
      expect(me.permissions).toContain('tms.operation.manage');
    }
  });

  it('opens Plus features on Plus and keeps cost control for Pro', async () => {
    const client = onPlan({ tier: 'plus', saas: true });

    await expect(client.resources.list({})).resolves.toMatchObject({ items: [] });
    await expect(client.addonLibrary.list({})).resolves.toMatchObject({ items: [] });
    await expect(client.reports.profitability(YEAR)).rejects.toMatchObject(needs('Pro'));
    expect((await client.settings.me()).outOfPlan).toEqual({ costs: 'pro', listings: 'pro' });
  });

  it('opens everything on Pro and on self-hosted installations', async () => {
    for (const plan of [
      { tier: 'pro', saas: true },
      { tier: 'starter', saas: false },
    ] satisfies MemberPlan[]) {
      const client = onPlan(plan);

      await expect(client.reports.profitability(YEAR)).resolves.toBeDefined();
      expect((await client.settings.me()).outOfPlan).toEqual({});
    }
  });

  it('holds one active sales channel on Starter, inactive ones not counting', async () => {
    const client = onPlan({ tier: 'starter', saas: true });

    const first = await client.channels.create({ name: 'Website', kind: 'api' });

    await expect(client.channels.create({ name: 'Agency', kind: 'agent' })).rejects.toMatchObject(
      channelLimit('Starter', 1, 'Plus'),
    );

    const spare = await client.channels.create({ name: 'Agency', kind: 'agent', active: false });

    await expect(client.channels.update({ id: spare.id, active: true })).rejects.toMatchObject(
      channelLimit('Starter', 1, 'Plus'),
    );

    await client.channels.update({ id: first.id, active: false });
    await expect(client.channels.update({ id: spare.id, active: true })).resolves.toMatchObject({
      active: true,
    });
  });

  it('names Free, and Starter for an organisation with no tier, in the channel limit', async () => {
    for (const [tier, current] of [
      ['free', 'Free'],
      [null, 'Starter'],
    ] as const) {
      const client = onPlan({ tier, saas: true });

      await client.channels.create({ name: 'Website', kind: 'api' });
      await expect(client.channels.create({ name: 'Agency', kind: 'agent' })).rejects.toMatchObject(
        channelLimit(current, 1, 'Plus'),
      );
    }
  });

  it('holds three active sales channels on Plus', async () => {
    const client = onPlan({ tier: 'plus', saas: true });

    for (const name of ['One', 'Two', 'Three']) await client.channels.create({ name, kind: 'api' });

    await expect(client.channels.create({ name: 'Four', kind: 'api' })).rejects.toMatchObject(
      channelLimit('Plus', 3, 'Pro'),
    );
  });

  it('holds three tours on Free, and any number on Starter', async () => {
    const free = onPlan({ tier: 'free', saas: true });

    for (const name of ['One', 'Two', 'Three']) await free.tours.create(tour(name));

    await expect(free.tours.create(tour('Four'))).rejects.toMatchObject({
      code: 'PLAN_LIMIT',
      status: 402,
      message: 'Your Free plan holds 3 tours: buy Starter for more',
      data: { max: 3, current: 'free', tier: 'starter' },
    });

    const starter = onPlan({ tier: 'starter', saas: true });

    for (const name of ['One', 'Two', 'Three', 'Four']) await starter.tours.create(tour(name));
  });
});
