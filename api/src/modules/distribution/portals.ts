import { WebOrigin } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';

/** The web addresses a channel's site runs on, as core's `portals.save` takes them. */
export const Origins = z
  .array(WebOrigin)
  .max(20)
  .refine((list) => new Set(list).size === list.length, 'each web address once');

interface Site {
  id: string;
  name: string;
  origins: string[];
}

const passPortalError = passCoreError('portals');

/**
 * Saves the channel as a portal in core and keeps the id core gave it. Core upserts by the
 * channel's id, so saving again is safe. Runs outside any transaction.
 */
export const savePortal = async (orgId: string, channel: Site) => {
  const portal = await core
    .forOrg(orgId)
    .portals.save({ recordId: channel.id, name: channel.name, origins: channel.origins })
    .catch(passPortalError);

  await withOrg(orgId, (tx) =>
    tx
      .update(channels)
      .set({ portalId: portal.id, portalShared: false })
      .where(eq(channels.id, channel.id)),
  );

  return portal.id;
};

/** The channel joins a portal made in Settings › Portals, which other plugins' records may share. */
export const attachPortal = async (orgId: string, channelId: string, portalId: string) => {
  const portal = await core
    .forOrg(orgId)
    .portals.attach({ id: portalId, recordId: channelId })
    .catch(passPortalError);

  return portal;
};

/** The channel comes off its portal in core; the portal and its accounts stay the organisation's. */
export const detachPortal = (orgId: string, channelId: string) =>
  core.forOrg(orgId).portals.detach({ recordId: channelId }).catch(passPortalError);

/** Keeps the shared portal's id and web addresses on the channel. */
export const keepSharedPortal = (tx: Tx, channelId: string, portalId: string, origins: string[]) =>
  tx
    .update(channels)
    .set({ portalId, portalShared: true, origins })
    .where(eq(channels.id, channelId));

/** The channel's portal id, saving the portal in core the first time it is needed. */
const portalOf = async (orgId: string, channel: Site & { portalId: string | null }) =>
  channel.portalId ?? savePortal(orgId, channel);

/** Like `portalOf`, but null when core fails: for reads that work without it. */
export const portalIfSaved = (orgId: string, channel: Site & { portalId: string | null }) =>
  portalOf(orgId, channel).catch((error: unknown) => {
    logger.warn({ err: error, orgId, channelId: channel.id }, 'core did not save the portal');

    return null;
  });

/** The portal id of the channel with this id, or null when there is no such channel. */
export const portalOfChannel = async (orgId: string, channelId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx
      .select({
        id: channels.id,
        name: channels.name,
        origins: channels.origins,
        portalId: channels.portalId,
      })
      .from(channels)
      .where(eq(channels.id, channelId)),
  );

  return channel ? portalOf(orgId, channel) : null;
};

/** The channel on this core portal, in the organisation, or undefined. */
export const channelOfPortal = async (orgId: string, portalId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx
      .select({
        id: channels.id,
        origins: channels.origins,
        active: channels.active,
        portalScopes: channels.portalScopes,
      })
      .from(channels)
      .where(eq(channels.portalId, portalId)),
  );

  return channel;
};
