import { createHash } from 'node:crypto';
import { and, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import { tours } from '#/db/schema/catalog.ts';
import type { WebsiteContent } from '#/db/schema/website.ts';
import { filled } from '#/modules/website/content.ts';
import { blankFor, previewOpens, websiteOf } from '#/modules/website/store.ts';
import { refuse } from '#/modules/shared.ts';
import { sold } from './catalog.ts';
import { fetches } from './orpc.ts';

// The website as visitors see it: the published version, or for a member's preview link the
// draft. Words come filled in each language the website offers; pictures as addresses that work in
// an `<img src>`; featured tours only while on sale.

const Words = z.object({ mn: z.string(), en: z.string() });

const Language = z.enum(['mn', 'en']);

const Colour = z.string().regex(/^#[0-9a-f]{6}$/);

/** A preview link's token, as `website.preview` made it. */
const PreviewToken = z.string().regex(/^[\w-]{20,100}$/);

const WebsiteView = z.object({
  /** `published`: visitors see it; `blank`: never published; `preview`: a member's draft. */
  status: z.enum(['published', 'blank', 'preview']),
  /** Changes whenever anything shown changes: a cache key for the website's stylesheet. */
  version: z.string(),
  name: z.string(),
  languages: z.array(Language),
  defaultLanguage: Language,
  colours: z.object({ primary: Colour, accent: Colour }),
  logo: z.string().nullable(),
  favicon: z.string().nullable(),
  hero: z.string().nullable(),
  headline: Words,
  intro: Words,
  about: Words,
  footer: Words,
  seoTitle: Words,
  seoDescription: Words,
  address: Words,
  email: z.string(),
  phone: z.string(),
  social: z.object({
    facebook: z.string(),
    instagram: z.string(),
    youtube: z.string(),
    tiktok: z.string(),
    x: z.string(),
  }),
  legal: z.object({ terms: z.string(), privacy: z.string(), booking: z.string() }),
  /** Tours to feature, in order: those on sale on the channel now. */
  featuredTourIds: z.array(z.string()),
  /** Destinations to highlight, in order, by name. */
  destinations: z.array(z.string()),
});

/** A website picture's public address; a preview's carries its token, as only it may show it. */
const websiteImageUrl = (
  orgId: string,
  channelId: string,
  fileId: string,
  preview: string | null,
) =>
  `${config.publicUrl}/public/images/website/${[orgId, channelId, fileId].map(encodeURIComponent).join('/')}${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`;

const viewOf = (
  content: WebsiteContent,
  status: z.infer<typeof WebsiteView>['status'],
  picture: (fileId: string | null) => string | null,
  onSale: Set<string>,
) => {
  const words = (
    key: 'headline' | 'intro' | 'about' | 'footer' | 'seoTitle' | 'seoDescription' | 'address',
  ) => filled(content[key], content);

  const view = {
    status,
    name: content.name,
    languages: content.languages,
    defaultLanguage: content.defaultLanguage,
    colours: content.colours,
    logo: picture(content.logoFileId),
    favicon: picture(content.faviconFileId),
    hero: picture(content.heroFileId),
    headline: words('headline'),
    intro: words('intro'),
    about: words('about'),
    footer: words('footer'),
    seoTitle: words('seoTitle'),
    seoDescription: words('seoDescription'),
    address: words('address'),
    email: content.email,
    phone: content.phone,
    social: content.social,
    legal: content.legal,
    featuredTourIds: content.featuredTourIds.filter((id) => onSale.has(id)),
    destinations: content.destinations,
  };

  return {
    ...view,
    version: createHash('sha256').update(JSON.stringify(view)).digest('base64url').slice(0, 16),
  };
};

const website = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/site/website',
    summary:
      "The channel's website as visitors see it: name, languages, colours, pictures, words, contact and home page; with a member's preview token (secret key only), the draft",
    tags: ['Site'],
  })
  .input(z.object({ preview: PreviewToken.optional() }))
  .output(WebsiteView)
  .handler(async ({ input, context: { tx, member, channelId, caller } }) => {
    const preview = input.preview ?? null;

    if (preview && !caller.server) {
      throw refuse('FORBIDDEN', 'Only the website server opens a preview');
    }

    if (preview && !(await previewOpens(tx, channelId, preview))) {
      throw refuse(
        'NOT_FOUND',
        'This preview link has ended: make a new one in Settings › Website',
      );
    }

    const row = await websiteOf(tx, channelId);
    const status = preview ? 'preview' : row.published ? 'published' : 'blank';

    // A website never published shows the channel's name and the default colours: no draft.
    const shown = preview ? row.draft : (row.published ?? (await blankFor(tx, channelId)));

    const onSale = shown.featuredTourIds.length
      ? new Set(
          (
            await tx
              .select({ id: tours.id })
              .from(tours)
              .where(and(sold(tx, channelId), inArray(tours.id, shown.featuredTourIds)))
          ).map((tour) => tour.id),
        )
      : new Set<string>();

    return viewOf(
      shown,
      status,
      (fileId) => fileId && websiteImageUrl(member.orgId, channelId, fileId, preview),
      onSale,
    );
  });

export const websiteRoutes = { website };
