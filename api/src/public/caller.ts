import type { PluginPlan } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { CHANNEL_ACTOR } from '#/db/outbox.ts';
import type { ApiScope } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { channelOfPortal } from '#/modules/distribution/portals.ts';

export interface Caller {
  orgId: string;
  channelId: string;
  /** The channel's portal in core: the portal token's, or the signed-in traveller's. */
  portalId: string;
  /** What the channel lets its portal do (`tms_channels.portal_scopes`). */
  scopes: ApiScope[];
}

export type Plan = Pick<PluginPlan, 'tier' | 'access' | 'saas' | 'bundles'>;

export type PlanOf = (orgId: string) => Promise<Plan>;

interface Refused {
  refused: string;
}

/** The channel on the portal, if it may call. */
export const portalCaller = async (orgId: string, portalId: string): Promise<Caller | Refused> => {
  const channel = await channelOfPortal(orgId, portalId);

  if (!channel) return { refused: 'No Tours channel runs this portal' };

  if (!channel.active) return { refused: 'This channel is switched off' };

  return { orgId, channelId: channel.id, portalId, scopes: channel.portalScopes };
};

const GRANTS: Record<ApiScope, Permission[]> = {
  'catalog:read': [PERMISSIONS.view],
  'bookings:read': [PERMISSIONS.bookingView, PERMISSIONS.passengerPersonal],
  'bookings:write': [
    PERMISSIONS.bookingManage,
    PERMISSIONS.bookingCancel,
    PERMISSIONS.passengerPersonal,
  ],
  'bookings:confirm': [PERMISSIONS.bookingConfirm],
};

/** Someone outside the office, acting as `userId` with these permissions under the org's plan. */
export const outsider = (
  who: Pick<PluginMember, 'userId' | 'orgId' | 'role' | 'permissions'>,
  plan: Plan,
): PluginMember => ({
  ...who,
  can: (action) => who.permissions.includes(action),
  tier: plan.tier,
  access: plan.access,
  saas: plan.saas,
  bundles: plan.bundles,
  canChange: () => plan.access === 'full' || plan.access === 'warning',
});

export const memberOf = (caller: Caller, plan: Plan): PluginMember =>
  outsider(
    {
      userId: `${CHANNEL_ACTOR}${caller.channelId}`,
      orgId: caller.orgId,
      role: 'channel',
      permissions: caller.scopes.flatMap((scope) => GRANTS[scope]),
    },
    plan,
  );

const PLAN_TTL = 5 * 60_000;
const plans = new Map<string, { plan: Plan; at: number }>();

export const corePlan: PlanOf = async (orgId) => {
  const known = plans.get(orgId);

  if (known && Date.now() - known.at < PLAN_TTL) return known.plan;

  try {
    const { tier, access, saas, bundles } = await core.forOrg(orgId).saas.pluginPlan();
    const plan = { tier, access, saas, bundles };

    plans.set(orgId, { plan, at: Date.now() });

    return plan;
  } catch (error) {
    if (!known) throw error;

    logger.warn({ err: error, orgId }, 'core did not answer for the plan: using the last one');

    return known.plan;
  }
};
