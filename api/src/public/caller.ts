import type { PluginPlan } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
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
  /** The channel's website in core, once saved. */
  websiteId: string | null;
  scopes: ApiScope[];
}

export type Plan = Pick<PluginPlan, 'tier' | 'access' | 'saas' | 'bundles'>;

export type PlanOf = (orgId: string) => Promise<Plan>;

interface Refused {
  refused: string;
}

const NOT_VALID: Refused = { refused: 'This API key is not valid' };

const isRevoked = isNotNull(apiKeys.revokedAt).mapWith(Boolean);
const isExpired = sql<boolean>`coalesce(${apiKeys.expiresAt} <= now(), false)`.mapWith(Boolean);

/** The first key `where` picks, live keys of active channels first, if it may call. */
const keyCaller = (orgId: string, where: SQL, missing: Refused): Promise<Caller | Refused> =>
  withOrg(orgId, async (tx) => {
    const [found] = await tx
      .select({
        keyId: apiKeys.id,
        channelId: apiKeys.channelId,
        websiteId: channels.websiteId,
        scopes: apiKeys.scopes,
        revoked: isRevoked,
        expired: isExpired,
        channelOn: channels.active,
      })
      .from(apiKeys)
      .innerJoin(channels, eq(channels.id, apiKeys.channelId))
      .where(where)
      .orderBy(desc(channels.active), isRevoked, isExpired, desc(apiKeys.createdAt))
      .limit(1);

    if (!found) return missing;

    const { revoked, expired, channelOn, ...row } = found;

    if (revoked) return { refused: 'This API key is revoked' };

    if (expired) return { refused: 'This API key has expired' };

    if (!channelOn) return { refused: 'This channel is switched off' };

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

export const callerOf = async (key: string | undefined) => {
  if (!key) return { refused: 'Send the API key in the x-api-key header' };

  const orgId = orgOfKey(key);

  if (!orgId) return NOT_VALID;

  return keyCaller(orgId, eq(apiKeys.keyHash, hashKey(key)), NOT_VALID);
};

/** Core's agents send a traveller's token without a key and act by the key of the channel they signed in on. */
export const websiteCallerOf = (orgId: string, websiteId: string) =>
  keyCaller(orgId, eq(channels.websiteId, websiteId), {
    refused: "This website's channel has no API key",
  });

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
