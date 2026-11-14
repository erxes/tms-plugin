import type { PluginPlan } from '@erxes/core-contract';
import { bearerOf, type PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import { core, type Permission, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { CHANNEL_ACTOR } from '#/db/outbox.ts';
import { channels } from '#/db/schema/catalog.ts';
import { type ApiScope, apiKeys } from '#/db/schema/distribution.ts';
import { logger } from '#/logger.ts';
import { hashKey, orgOfKey } from '#/modules/distribution/keys.ts';

export interface Caller {
  orgId: string;
  keyId: string;
  channelId: string;
  scopes: ApiScope[];
}

export type Plan = Pick<PluginPlan, 'tier' | 'access'>;

export type PlanOf = (orgId: string) => Promise<Plan>;

export const callerOf = async (authorization: string | undefined): Promise<Caller | null> => {
  const key = bearerOf(authorization);
  const orgId = key ? orgOfKey(key) : null;

  if (!key || !orgId) return null;

  return withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ keyId: apiKeys.id, channelId: apiKeys.channelId, scopes: apiKeys.scopes })
      .from(apiKeys)
      .innerJoin(channels, eq(channels.id, apiKeys.channelId))
      .where(
        and(
          eq(apiKeys.keyHash, hashKey(key)),
          isNull(apiKeys.revokedAt),
          or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, sql`now()`)),
          eq(channels.active, true),
        ),
      );

    if (!row) return null;

    await tx
      .update(apiKeys)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(apiKeys.id, row.keyId),
          or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, sql`now() - interval '1 minute'`)),
        ),
      );

    return { orgId, ...row };
  });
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

export const memberOf = (caller: Caller, plan: Plan): PluginMember => {
  const permissions: string[] = caller.scopes.flatMap((scope) => GRANTS[scope]);

  return {
    userId: `${CHANNEL_ACTOR}${caller.channelId}`,
    orgId: caller.orgId,
    role: 'channel',
    permissions,
    can: (action) => permissions.includes(action),
    tier: plan.tier,
    access: plan.access,
    canChange: () => plan.access === 'full' || plan.access === 'warning',
  };
};

const PLAN_TTL = 5 * 60_000;
const plans = new Map<string, { plan: Plan; at: number }>();

export const corePlan: PlanOf = async (orgId) => {
  const known = plans.get(orgId);

  if (known && Date.now() - known.at < PLAN_TTL) return known.plan;

  try {
    const { tier, access } = await core.forOrg(orgId).saas.pluginPlan();

    plans.set(orgId, { plan: { tier, access }, at: Date.now() });

    return { tier, access };
  } catch (error) {
    if (!known) throw error;

    logger.warn({ err: error, orgId }, 'core did not answer for the plan: using the last one');

    return known.plan;
  }
};
