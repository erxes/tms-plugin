import { WebOrigin } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { type ApiScope, channels } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { Id, Name, refuse } from '../shared.ts';

/** What a portal needs to take a booking online, from seats held to confirmation. */
const BOOKING_SCOPES: ApiScope[] = ['bookings:read', 'bookings:write', 'bookings:confirm'];

export const canBookOnline = (scopes: ApiScope[]) =>
  BOOKING_SCOPES.every((scope) => scopes.includes(scope));

/** The web addresses a new portal's site runs on, as core's `portals.save` takes them. */
export const Origins = z
  .array(WebOrigin)
  .max(20)
  .refine((list) => new Set(list).size === list.length, 'each web address once');

/**
 * Where a channel's travellers sign in: a portal made in Settings › Portals, or a new one. Its
 * name and web addresses are core's from then on, edited in Settings › Portals.
 */
export const PortalChoice = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), portalId: Id }),
  z.object({ kind: z.literal('new'), name: Name, origins: Origins }),
]);

export type PortalChoice = z.infer<typeof PortalChoice>;

const passPortalError = passCoreError('portals');

const coded = (error: unknown, code: string) => error instanceof ORPCError && error.code === code;

/** A portal of the organisation in core, with the plugins on it; 404 when core has none. */
export const portalIn = (orgId: string, portalId: string) =>
  core
    .forOrg(orgId)
    .portals.get({ id: portalId })
    .catch((error: unknown) => {
      if (coded(error, 'NOT_FOUND')) throw refuse('NOT_FOUND', 'No such portal');

      return passPortalError(error);
    });

/** Refuses a portal that is not there or already has a channel: a portal takes one. */
export const assertPortalFree = async (orgId: string, portalId: string) => {
  const portal = await portalIn(orgId, portalId);

  if (portal.plugins.includes(PLUGIN))
    throw refuse(
      'BAD_REQUEST',
      'That portal already has a sales channel on it — a portal takes one',
    );
};

/**
 * Puts the channel on the portal the member chose and returns its id. A new portal starts at the
 * choice's name and web addresses; the channel's old portal stays the organisation's. Calls core
 * outside any transaction: core writes its own audit entries for the organisation.
 */
export const joinPortal = async (
  orgId: string,
  channel: { id: string; portalId: string | null },
  choice: PortalChoice,
) => {
  const portals = core.forOrg(orgId).portals;

  if (choice.kind === 'existing') {
    await assertPortalFree(orgId, choice.portalId);
    await portals.attach({ id: choice.portalId, recordId: channel.id }).catch(passPortalError);

    return choice.portalId;
  }

  // `save` renames the portal a record is on, so the channel leaves its portal first.
  if (channel.portalId) {
    await portals.detach({ recordId: channel.id }).catch((error: unknown) => {
      if (!coded(error, 'UNKNOWN_PORTAL')) passPortalError(error);
    });
    await withOrg(orgId, (tx) =>
      tx.update(channels).set({ portalId: null }).where(eq(channels.id, channel.id)),
    );
  }

  const portal = await portals
    .save({ recordId: channel.id, name: choice.name, origins: choice.origins })
    .catch(passPortalError);

  return portal.id;
};

/** The portal id of the channel with this id, or null when it has none or there is no channel. */
export const portalOfChannel = async (orgId: string, channelId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx.select({ portalId: channels.portalId }).from(channels).where(eq(channels.id, channelId)),
  );

  return channel?.portalId ?? null;
};

/** The channel on this core portal, in the organisation, or undefined. */
export const channelOfPortal = async (orgId: string, portalId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx
      .select({
        id: channels.id,
        active: channels.active,
        portalScopes: channels.portalScopes,
      })
      .from(channels)
      .where(eq(channels.portalId, portalId)),
  );

  return channel;
};

const ORIGINS_TTL = 60_000;
const knownOrigins = new Map<string, { origins: string[]; at: number }>();

/**
 * The portal's web addresses as Settings › Portals has them, kept a minute per portal: none for a
 * portal core no longer has. When core does not answer, the last ones known, or null.
 */
export const portalOrigins = async (orgId: string, portalId: string) => {
  const known = knownOrigins.get(portalId);

  if (known && Date.now() - known.at < ORIGINS_TTL) return known.origins;

  try {
    const { origins } = await core
      .forOrg(orgId)
      .portals.get({ id: portalId })
      .catch((error: unknown) => {
        if (coded(error, 'NOT_FOUND')) return { origins: [] };

        throw error;
      });

    knownOrigins.set(portalId, { origins, at: Date.now() });

    return origins;
  } catch (error) {
    logger.warn({ err: error, orgId, portalId }, 'core did not answer for the portal');

    return known?.origins ?? null;
  }
};
