import { WebOrigin } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';

/** The web addresses a channel's site runs on, as core's `websites.save` takes them. */
export const Origins = z
  .array(WebOrigin)
  .max(20)
  .refine((list) => new Set(list).size === list.length, 'each web address once');

interface Site {
  id: string;
  name: string;
  origins: string[];
}

const passWebsiteError = passCoreError('websites');

/**
 * Saves the channel as a website in core and keeps the id core gave it. Core upserts by the
 * channel's id, so saving again is safe. Runs outside any transaction.
 */
export const saveWebsite = async (orgId: string, channel: Site) => {
  const website = await core
    .forOrg(orgId)
    .websites.save({ recordId: channel.id, name: channel.name, origins: channel.origins })
    .catch(passWebsiteError);

  await withOrg(orgId, (tx) =>
    tx.update(channels).set({ websiteId: website.id }).where(eq(channels.id, channel.id)),
  );

  return website.id;
};

/** The channel's website id, saving the website in core the first time it is needed. */
export const websiteOf = async (orgId: string, channel: Site & { websiteId: string | null }) =>
  channel.websiteId ?? saveWebsite(orgId, channel);

/** Like `websiteOf`, but null when core fails: for reads that work without it. */
export const websiteIfSaved = (orgId: string, channel: Site & { websiteId: string | null }) =>
  websiteOf(orgId, channel).catch((error: unknown) => {
    logger.warn({ err: error, orgId, channelId: channel.id }, 'core did not save the website');

    return null;
  });

/** The website id of the channel with this id, or null when there is no such channel. */
export const websiteOfChannel = async (orgId: string, channelId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx
      .select({
        id: channels.id,
        name: channels.name,
        origins: channels.origins,
        websiteId: channels.websiteId,
      })
      .from(channels)
      .where(eq(channels.id, channelId)),
  );

  return channel ? websiteOf(orgId, channel) : null;
};

/** The active channel whose core website this is, in the organisation, or undefined. */
export const channelOfWebsite = async (orgId: string, websiteId: string) => {
  const [channel] = await withOrg(orgId, (tx) =>
    tx
      .select({ id: channels.id, origins: channels.origins, active: channels.active })
      .from(channels)
      .where(eq(channels.websiteId, websiteId)),
  );

  return channel;
};
