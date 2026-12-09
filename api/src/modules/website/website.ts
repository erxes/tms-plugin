import { randomBytes } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { type WebsiteContent as Stored, websitePreviews } from '#/db/schema/website.ts';
import { callsCore, reads, readsCore, writes } from '#/orpc.ts';
import { channels } from '#/db/schema/catalog.ts';
import { portalOrigins } from '../distribution/portals.ts';
import { pictureOf } from '../tours/pictures.ts';
import { found, Id, refuse } from '../shared.ts';
import { blankWebsite, filesOf, WebsiteContent } from './content.ts';
import { choicesOf, offSaleOf } from './choices.ts';
import { readiness } from './readiness.ts';
import { hashOf, memberView, store, websiteOf } from './store.ts';

// Settings › Website: a channel's website, as members edit, preview and publish it. Saving changes
// the draft only; visitors see a version once a member who may also list tours publishes it.

const Channel = z.object({ channelId: Id });

const Website = z.object({
  channelId: z.string(),
  draft: WebsiteContent,
  /** What visitors see; null until first published. */
  published: WebsiteContent.nullable(),
  publishedAt: z.date().nullable(),
  publishedBy: z.string().nullable(),
  updatedAt: z.date().nullable(),
  updatedBy: z.string().nullable(),
  /** The draft differs from what visitors see. */
  changed: z.boolean(),
  /** Featured tours, in the draft or the published version, that are not on sale any more. */
  offSale: z.array(z.object({ id: z.string(), name: z.string() })),
});

type Saved = Awaited<ReturnType<typeof websiteOf>>;

/** The website as members see it, with the featured tours visitors no longer see. */
const viewed = async (tx: Tx, website: Saved) => {
  const featured = new Set([
    ...website.draft.featuredTourIds,
    ...(website.published?.featuredTourIds ?? []),
  ]);

  return {
    ...memberView(website),
    offSale: await offSaleOf(tx, website.channelId, [...featured]),
  };
};

/** How long a preview link opens the draft. */
const PREVIEW_MINUTES = 60;

const get = reads(PERMISSIONS.channelManage)
  .route({ summary: "Get a sales channel's website: its draft and the version visitors see" })
  .input(Channel)
  .output(Website)
  .handler(async ({ input, context: { tx } }) => viewed(tx, await websiteOf(tx, input.channelId)));

const choices = reads(PERMISSIONS.channelManage)
  .route({
    summary:
      "List the tours on sale on a channel and their destinations, for its website's home page",
  })
  .input(Channel)
  .output(
    z.object({
      tours: z.array(z.object({ id: z.string(), name: z.string() })),
      destinations: z.array(z.string()),
    }),
  )
  .handler(async ({ input, context: { tx } }) => choicesOf(tx, input.channelId));

const domains = readsCore(PERMISSIONS.channelManage)
  .route({
    summary: "Get the web addresses of a channel's portal in core, where its website answers",
  })
  .input(Channel)
  .output(
    z.object({
      portalId: z.string().nullable(),
      /** The portal's web addresses, the first the main one; null when core does not answer. */
      origins: z.array(z.string()).nullable(),
    }),
  )
  .handler(async ({ input, context: { member } }) => {
    const [channel] = await withOrg(member.orgId, (tx) =>
      tx
        .select({ portalId: channels.portalId })
        .from(channels)
        .where(eq(channels.id, input.channelId)),
    );

    const { portalId } = found(channel, 'No such channel');

    return { portalId, origins: portalId ? await portalOrigins(member.orgId, portalId) : [] };
  });

/**
 * Pictures new to the website must be the organisation's files in core, and pictures; tours to
 * feature must be on sale on the channel; destinations, ones its tours go to.
 */
const checked = async (orgId: string, channelId: string, draft: Stored) => {
  const { current, offer } = await withOrg(orgId, async (tx) => ({
    current: await websiteOf(tx, channelId),
    offer: await choicesOf(tx, channelId),
  }));

  const known = new Set([
    ...filesOf(current.draft),
    ...(current.published ? filesOf(current.published) : []),
  ]);

  for (const fileId of filesOf(draft)) if (!known.has(fileId)) await pictureOf(orgId, fileId);

  // A tour or place chosen before stays chosen once it stops selling: visitors skip it, and
  // `offSale` tells the member. Only a new pick must be on sale now.
  const chosen = [current.draft, ...(current.published ? [current.published] : [])];

  const onSale = new Set([
    ...offer.tours.map((tour) => tour.id),
    ...chosen.flatMap((one) => one.featuredTourIds),
  ]);

  const missingTour = draft.featuredTourIds.find((id) => !onSale.has(id));

  if (missingTour) {
    throw refuse('BAD_REQUEST', 'Feature only tours on sale on this channel');
  }

  const places = new Set([...offer.destinations, ...chosen.flatMap((one) => one.destinations)]);

  if (draft.destinations.some((name) => !places.has(name))) {
    throw refuse('BAD_REQUEST', 'Highlight only destinations this channel’s tours go to');
  }
};

const save = callsCore(PERMISSIONS.channelManage)
  .route({ summary: "Save a channel's website draft; visitors see it once it is published" })
  .input(Channel.extend({ draft: WebsiteContent }))
  .output(Website)
  .handler(async ({ input: { channelId, draft }, context: { member } }) => {
    await checked(member.orgId, channelId, draft);

    return withOrg(member.orgId, async (tx) =>
      viewed(tx, await store(tx, { channelId, orgId: member.orgId, by: member.userId }, draft)),
    );
  });

const publish = writes(PERMISSIONS.channelManage, PERMISSIONS.channelPublish)
  .route({ summary: "Publish a channel's website draft: visitors see it from then on" })
  .input(Channel)
  .output(Website)
  .handler(async ({ input: { channelId }, context: { tx, member } }) => {
    const { draft } = await websiteOf(tx, channelId);

    return viewed(
      tx,
      await store(tx, { channelId, orgId: member.orgId, by: member.userId }, draft, {
        at: new Date(),
      }),
    );
  });

const discard = writes(PERMISSIONS.channelManage)
  .route({ summary: "Discard a channel's website draft: back to what visitors see" })
  .input(Channel)
  .output(Website)
  .handler(async ({ input: { channelId }, context: { tx, member } }) => {
    const website = await websiteOf(tx, channelId);

    const reset =
      website.published ?? blankWebsite(website.draft.name, website.draft.defaultLanguage);

    return viewed(
      tx,
      await store(tx, { channelId, orgId: member.orgId, by: member.userId }, reset),
    );
  });

const preview = writes(PERMISSIONS.channelManage)
  .route({
    summary:
      "Make a link that shows a channel's website draft on its website for an hour, as visitors would see it once published",
  })
  .input(Channel)
  .output(z.object({ token: z.string(), expiresAt: z.date() }))
  .handler(async ({ input: { channelId }, context: { tx, member } }) => {
    await websiteOf(tx, channelId);

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + PREVIEW_MINUTES * 60_000);

    await tx
      .delete(websitePreviews)
      .where(
        and(eq(websitePreviews.channelId, channelId), lt(websitePreviews.expiresAt, new Date())),
      );
    await tx.insert(websitePreviews).values({
      orgId: member.orgId,
      channelId,
      tokenHash: hashOf(token),
      expiresAt,
      createdBy: member.userId,
    });

    return { token, expiresAt };
  });

export const websiteProcedures = {
  get,
  choices,
  domains,
  readiness,
  save,
  publish,
  discard,
  preview,
};
