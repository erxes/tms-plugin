import { foreignKey, index, jsonb, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { channels } from './catalog.ts';

// A sales channel's public website as the company presents it: its name, pictures, colours,
// words and contact (docs/site.md). Where the website answers, and with which keys, stays on the
// website server; nothing here is secret.

/** The languages a website may offer, as tours are written in them (`CONTENT_LANGUAGES`). */
type Language = 'mn' | 'en';

/** Words in each language; an empty one falls back to the website's default language. */
export type Words = Record<Language, string>;

/** Links the website shows: an https address, or empty for none. */
type Links<K extends string> = Record<K, string>;

/** What the company says on its website. `modules/website/content.ts` checks every field. */
export interface WebsiteContent {
  name: string;
  languages: Language[];
  defaultLanguage: Language;
  colours: { primary: string; accent: string };
  /** Core files of the organisation: pictures only. */
  logoFileId: string | null;
  faviconFileId: string | null;
  heroFileId: string | null;
  headline: Words;
  intro: Words;
  about: Words;
  footer: Words;
  seoTitle: Words;
  seoDescription: Words;
  email: string;
  phone: string;
  address: Words;
  social: Links<'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'x'>;
  legal: Links<'terms' | 'privacy' | 'booking'>;
  /** Tours the home page features, in order; a tour no longer on sale drops out when shown. */
  featuredTourIds: string[];
  /** Destinations the home page highlights, in order, by name as tours give them. */
  destinations: string[];
}

/**
 * A channel's website: the draft members edit and preview, and the version visitors see. Saving
 * changes only the draft; publishing copies it to `published`. Null `published`: never published,
 * so the website shows the channel's name and the default colours.
 */
export const websites = table(
  'websites',
  {
    ...base(),
    channelId: text().notNull(),
    draft: jsonb().$type<WebsiteContent>().notNull(),
    published: jsonb().$type<WebsiteContent>(),
    publishedAt: timestamp({ withTimezone: true }),
    publishedBy: text(),
    updatedBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_websites_org_channel_key').on(t.orgId, t.channelId),
    foreignKey({
      name: 'tms_websites_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }).onDelete('cascade'),
  ],
);

/**
 * A member's link to preview a channel's website draft: the website server trades the token for
 * the draft until it lapses. Only the token's SHA-256 is kept.
 */
export const websitePreviews = table(
  'website_previews',
  {
    ...base(),
    channelId: text().notNull(),
    tokenHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_website_previews_org_token_key').on(t.orgId, t.tokenHash),
    index('tms_website_previews_org_channel_idx').on(t.orgId, t.channelId, t.expiresAt),
    foreignKey({
      name: 'tms_website_previews_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }).onDelete('cascade'),
  ],
);
