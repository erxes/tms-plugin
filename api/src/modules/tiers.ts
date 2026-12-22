import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { count, eq, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { english } from './shared.ts';

/** The marketplace's tiers: Free, Starter, then Plus and Pro. */
type Tier = NonNullable<PluginMember['tier']>;

/** The tiers above Free and Starter, by their marketplace names. */
export const HIGHER_TIERS = { plus: 'Plus', pro: 'Pro' } as const;

export type PaidTier = keyof typeof HIGHER_TIERS;

/** Every tier by its marketplace name. */
const TIER_NAMES: Record<Tier, string> = { free: 'Free', starter: 'Starter', ...HIGHER_TIERS };

/** Free has Starter's features. */
const RANK: Record<Tier, number> = { free: 0, starter: 0, plus: 1, pro: 2 };

/** What a plan above Starter adds; everything else comes with every tier. */
export const FEATURES = [
  'readiness',
  'resources',
  'suppliers',
  'addons',
  'schedules',
  'costs',
  'listings',
] as const;

export type Feature = (typeof FEATURES)[number];

/** The lowest tier each feature comes with. */
const NEEDS: Record<Feature, PaidTier> = {
  readiness: 'plus',
  resources: 'plus',
  suppliers: 'plus',
  addons: 'plus',
  schedules: 'plus',
  costs: 'pro',
  listings: 'pro',
};

/**
 * Each feature's procedures: a router area, or one procedure in it. Manifest, attendance, the
 * operations dashboard and resource conflicts stay open: Starter's departures read them.
 */
const PROCEDURES: Record<Feature, string[]> = {
  readiness: ['operations.readiness', 'operations.markReady', 'rooming', 'tasks'],
  resources: [
    'resources',
    'resourceUnavailability.list',
    'resourceUnavailability.create',
    'resourceUnavailability.update',
    'assignments',
  ],
  suppliers: ['suppliers', 'supplierCommitments'],
  addons: ['addons', 'addonLibrary', 'bookingAddons'],
  schedules: ['bookings.setSchedule'],
  costs: [
    'costs',
    'supplierPayables',
    'reports.profitability',
    'reports.departureProfitability',
    'reports.channelSales',
  ],
  listings: ['listings.save', 'listings.remove'],
};

/** The feature each permission belongs to, when it means nothing without it. */
const PERMISSION_FEATURES = new Map<string, Feature>([
  [PERMISSIONS.resourceManage, 'resources'],
  [PERMISSIONS.supplierManage, 'suppliers'],
  [PERMISSIONS.supplierApprove, 'suppliers'],
  [PERMISSIONS.supplierContract, 'suppliers'],
  [PERMISSIONS.costView, 'costs'],
  [PERMISSIONS.costManage, 'costs'],
  [PERMISSIONS.costApprove, 'costs'],
  [PERMISSIONS.channelPublish, 'listings'],
]);

/** The organisation's tier: one with none is on Starter. */
const tierOf = (member: PluginMember): Tier => member.tier ?? 'starter';

const rankOf = (member: PluginMember) => RANK[tierOf(member)];

/**
 * The tier `feature` needs that the organisation has not bought, or null when its plan covers it.
 * Self-hosted installations are never limited; a SaaS one with no tier is on Starter.
 */
export const featureMissing = (member: PluginMember, feature: Feature): PaidTier | null => {
  if (!member.saas) return null;

  const needed = NEEDS[feature];

  return rankOf(member) >= RANK[needed] ? null : needed;
};

/** The features the organisation's plan lacks, each with the tier that adds it. */
export const missingFeatures = (member: PluginMember) =>
  Object.fromEntries(
    FEATURES.flatMap((feature) => {
      const tier = featureMissing(member, feature);

      return tier ? [[feature, tier]] : [];
    }),
  ) as Partial<Record<Feature, PaidTier>>;

const featureOf = (path: readonly string[]) => {
  const area = path[0] ?? '';
  const procedure = path.slice(0, 2).join('.');

  return FEATURES.find((feature) =>
    PROCEDURES[feature].some((entry) => entry === area || entry === procedure),
  );
};

/** The tier the procedure at `path` needs that the organisation has not bought, or null. */
export const procedureMissing = (member: PluginMember, path: readonly string[]) => {
  const feature = featureOf(path);

  return feature ? featureMissing(member, feature) : null;
};

/** The tier `action` needs that the organisation has not bought, or null. */
export const permissionMissing = (member: PluginMember, action: string) => {
  const feature = PERMISSION_FEATURES.get(action);

  return feature ? featureMissing(member, feature) : null;
};

/** The member as their plan limits them: `can` refuses what their tier does not include. */
export const withinPlan = (member: PluginMember): PluginMember => ({
  ...member,
  can: (action) => member.can(action) && !permissionMissing(member, action),
});

/** Refused for the plan: the reason in English, with the tier to buy. */
const refusedForPlan = (
  code: 'PLAN_REQUIRED' | 'PLAN_LIMIT',
  reason: string,
  params: Record<string, string>,
  data: Record<string, unknown>,
) =>
  new ORPCError(code, {
    status: 402,
    message: english({ reason, params }),
    data: { ...data, reason, params },
  });

export const planRequired = (tier: PaidTier) =>
  refusedForPlan(
    'PLAN_REQUIRED',
    'This needs the {{plan}} plan of TMS',
    { plan: HIGHER_TIERS[tier] },
    { tier },
  );

/** How many active sales channels each tier holds, and the tier to buy for more. */
const CHANNEL_LIMITS: Record<Tier, { max: number; more: PaidTier | null }> = {
  free: { max: 1, more: 'plus' },
  starter: { max: 1, more: 'plus' },
  plus: { max: 3, more: 'pro' },
  pro: { max: 10, more: null },
};

/** The most active sales channels the organisation's plan holds, or null when it holds any number. */
export const channelLimit = (member: PluginMember) =>
  member.saas ? { current: tierOf(member), ...CHANNEL_LIMITS[tierOf(member)] } : null;

/** Refuses one more active sales channel, naming the plan the organisation is on and the one to buy. */
export const planLimit = ({
  current,
  max,
  more,
}: {
  current: Tier;
  max: number;
  more: PaidTier | null;
}) => {
  const params = { current: TIER_NAMES[current], max: String(max) };

  if (!more) {
    return refusedForPlan(
      'PLAN_LIMIT',
      'Your {{current}} plan holds {{max}} active sales channels',
      params,
      { max, current, tier: null },
    );
  }

  return refusedForPlan(
    'PLAN_LIMIT',
    max === 1
      ? 'Your {{current}} plan holds {{max}} active sales channel: buy {{plan}} for more'
      : 'Your {{current}} plan holds {{max}} active sales channels: buy {{plan}} for more',
    { ...params, plan: HIGHER_TIERS[more] },
    { max, current, tier: more },
  );
};

/**
 * How many tours Free holds: every one made as a product counts, archived ones too, while a
 * quotation's private trips do not. Starter and above hold any number.
 */
const FREE_TOURS = 3;

/** Refuses one more tour past what Free holds. The lock counts two adds at once in turn. */
export const assertTourRoom = async (tx: Tx, member: PluginMember) => {
  if (!member.saas || member.tier !== 'free') return;

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tms:tours:${member.orgId}`}))`);

  const [row] = await tx.select({ total: count() }).from(tours).where(eq(tours.kind, 'product'));

  if ((row?.total ?? 0) >= FREE_TOURS) {
    throw refusedForPlan(
      'PLAN_LIMIT',
      'Your {{current}} plan holds {{max}} tours: buy {{plan}} for more',
      { current: TIER_NAMES.free, max: String(FREE_TOURS), plan: TIER_NAMES.starter },
      { max: FREE_TOURS, current: 'free', tier: 'starter' },
    );
  }
};
