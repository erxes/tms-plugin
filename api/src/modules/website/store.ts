import { createHash } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import type { Tx } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { settings } from '#/db/schema/settings.ts';
import { type WebsiteContent, websitePreviews, websites } from '#/db/schema/website.ts';
import { found } from '../shared.ts';
import { blankWebsite, filesOf } from './content.ts';

// A channel's website row as members and the website server read it. Row-level security keeps
// each organisation to its own; the channel id keeps each channel to its own.

/** The channel's name and the organisation's tour language: what a blank website starts from. */
export const blankFor = async (tx: Tx, channelId: string) => {
  const channel = found(
    (await tx.select({ name: channels.name }).from(channels).where(eq(channels.id, channelId)))[0],
    'No such channel',
  );

  const [own] = await tx.select({ language: settings.contentLanguage }).from(settings);

  return blankWebsite(channel.name, own?.language ?? 'mn');
};

/** The channel's website as saved; for one never saved, a blank draft and nothing published. */
export const websiteOf = async (tx: Tx, channelId: string) => {
  const [row] = await tx.select().from(websites).where(eq(websites.channelId, channelId));

  if (row) return { ...row, saved: true };

  return {
    channelId,
    draft: await blankFor(tx, channelId),
    published: null,
    publishedAt: null,
    publishedBy: null,
    updatedAt: null,
    updatedBy: null,
    saved: false,
  };
};

export type Website = Awaited<ReturnType<typeof websiteOf>>;

/** Writes the channel's draft, and its published version when given. */
export const store = async (
  tx: Tx,
  { channelId, orgId, by }: { channelId: string; orgId: string; by: string },
  draft: WebsiteContent,
  publish?: { at: Date },
) => {
  const published = publish && { published: draft, publishedAt: publish.at, publishedBy: by };

  await tx
    .insert(websites)
    .values({ orgId, channelId, draft, updatedBy: by, ...published })
    .onConflictDoUpdate({
      target: [websites.orgId, websites.channelId],
      set: { draft, updatedBy: by, updatedAt: new Date(), ...published },
    });

  return websiteOf(tx, channelId);
};

/** What members read: the row, and whether the draft differs from what visitors see. */
export const memberView = ({ saved: _saved, ...website }: Website) => ({
  channelId: website.channelId,
  draft: website.draft,
  published: website.published,
  publishedAt: website.publishedAt,
  publishedBy: website.publishedBy,
  updatedAt: website.updatedAt,
  updatedBy: website.updatedBy,
  changed: !isDeepStrictEqual(website.draft, website.published),
});

/** A preview token as kept: its SHA-256, so a leaked table opens no draft. */
export const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url');

/** Whether the token opens the channel's draft now. */
export const previewOpens = async (tx: Tx, channelId: string, token: string) => {
  const [preview] = await tx
    .select({ id: websitePreviews.id })
    .from(websitePreviews)
    .where(
      and(
        eq(websitePreviews.channelId, channelId),
        eq(websitePreviews.tokenHash, hashOf(token)),
        gt(websitePreviews.expiresAt, new Date()),
      ),
    );

  return Boolean(preview);
};

/**
 * Whether the website shows the file: one of its published pictures, or with a live preview token
 * of the channel, one of its draft's.
 */
export const shows = async (tx: Tx, channelId: string, fileId: string, preview: string | null) => {
  const [row] = await tx
    .select({ draft: websites.draft, published: websites.published })
    .from(websites)
    .where(eq(websites.channelId, channelId));

  if (!row) return false;

  if (row.published && filesOf(row.published).includes(fileId)) return true;

  return Boolean(
    preview && filesOf(row.draft).includes(fileId) && (await previewOpens(tx, channelId, preview)),
  );
};
