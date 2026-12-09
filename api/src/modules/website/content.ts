import { z } from 'zod';
import { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import type { WebsiteContent as Stored, Words } from '#/db/schema/website.ts';
import { Id } from '../shared.ts';

// What a company may say on its website, checked field by field. Every value is plain text or an
// https link: the website writes text as text, so markup a member types shows as typed, never
// runs.

type Language = (typeof CONTENT_LANGUAGES)[number];

/** A control character other than a tab or line break: never part of what a company writes. */
const control = (code: number) =>
  (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;

/** Whether the text has a control character: checked one UTF-16 unit at a time. */
const hasControl = (value: string) => {
  for (let at = 0; at < value.length; at += 1) if (control(value.charCodeAt(at))) return true;

  return false;
};

const plain = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !hasControl(value), { message: 'Use plain text: no control characters' });

const words = (max: number) => z.object({ mn: plain(max), en: plain(max) });

/** An https address, or empty for none: `javascript:` and plain http never show. */
const Link = z.union([
  z.literal(''),
  z
    .url({ protocol: /^https$/, error: 'Use an https:// address' })
    .max(500)
    .refine((value) => !new URL(value).username && !new URL(value).password, {
      message: 'An address carries no user name or password',
    }),
]);

const Colour = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, 'A colour is #rrggbb')
  .transform((value) => value.toLowerCase());

const Language = z.enum(CONTENT_LANGUAGES);

const unique = (list: unknown[]) => new Set(list).size === list.length;

export const WebsiteContent = z
  .object({
    name: plain(80).min(1, 'Give the website a name'),
    languages: z
      .array(Language)
      .min(1, 'Offer at least one language')
      .refine(unique, 'Each language once'),
    defaultLanguage: Language,
    colours: z.object({ primary: Colour, accent: Colour }),
    logoFileId: Id.nullable(),
    faviconFileId: Id.nullable(),
    heroFileId: Id.nullable(),
    headline: words(120),
    intro: words(300),
    about: words(2000),
    footer: words(300),
    seoTitle: words(70),
    seoDescription: words(160),
    email: z.union([z.literal(''), z.email('Enter an email address').max(200)]),
    phone: plain(40).regex(/^[+\d\s().-]*$/, 'A phone number has digits, spaces and + ( ) - only'),
    address: words(200),
    social: z.object({
      facebook: Link,
      instagram: Link,
      youtube: Link,
      tiktok: Link,
      x: Link,
    }),
    legal: z.object({ terms: Link, privacy: Link, booking: Link }),
    featuredTourIds: z.array(Id).max(6, 'Feature up to 6 tours').refine(unique, 'Each tour once'),
    destinations: z
      .array(plain(100).min(1))
      .max(8, 'Highlight up to 8 destinations')
      .refine(unique, 'Each destination once'),
  })
  .refine((content) => content.languages.includes(content.defaultLanguage), {
    message: 'The default language must be one the website offers',
    path: ['defaultLanguage'],
  }) satisfies z.ZodType<Stored>;

const none: Words = { mn: '', en: '' };

/** The colours a website starts with, until the company picks its own. */
export const DEFAULT_COLOURS = { primary: '#1d4ed8', accent: '#0f766e' } as const;

/**
 * A website the company has not set up: the channel's name, both languages with the
 * organisation's tour language first, and the default colours. Nothing else is filled in: no
 * contact, policy or claim the company didn't give.
 */
export const blankWebsite = (name: string, language: Language): Stored => ({
  name: name.slice(0, 80),
  languages: language === 'mn' ? ['mn', 'en'] : ['en', 'mn'],
  defaultLanguage: language,
  colours: { ...DEFAULT_COLOURS },
  logoFileId: null,
  faviconFileId: null,
  heroFileId: null,
  headline: none,
  intro: none,
  about: none,
  footer: none,
  seoTitle: none,
  seoDescription: none,
  email: '',
  phone: '',
  address: none,
  social: { facebook: '', instagram: '', youtube: '', tiktok: '', x: '' },
  legal: { terms: '', privacy: '', booking: '' },
  featuredTourIds: [],
  destinations: [],
});

/** The pictures a website shows, by core file id. */
export const filesOf = (content: Stored) =>
  [content.logoFileId, content.faviconFileId, content.heroFileId].filter(
    (fileId): fileId is string => Boolean(fileId),
  );

/**
 * Words in each language the website offers, an empty one filled from the default language; a
 * language the website doesn't offer is left empty.
 */
export const filled = (text: Words, content: Pick<Stored, 'languages' | 'defaultLanguage'>) => {
  const fallback = text[content.defaultLanguage];

  return {
    mn: content.languages.includes('mn') ? text.mn || fallback : '',
    en: content.languages.includes('en') ? text.en || fallback : '',
  };
};
