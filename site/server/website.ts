import { ORPCError } from '@orpc/client';
import type { Website } from '../app/context.ts';
import { logger } from './logger.ts';
import type { Vault } from './vault.ts';

// Each company's website as TMS publishes it: its name, languages, colours, pictures and words.
// The published version is kept per site for 20 seconds, so a publish shows within that; when TMS
// does not answer, the last version known keeps the site up for 10 minutes more. A member's
// preview of a draft is asked for every page and kept nowhere.

const KEEP_MS = 20_000;
const STALE_MS = 10 * 60_000;

interface Kept {
  website: Website;
  at: number;
}

/** The published website per site, kept and reused; one call to TMS at a time per site. */
export const websiteCache = (now: () => number = Date.now) => {
  const kept = new Map<string, Kept>();
  const asking = new Map<string, Promise<Website>>();

  const ask = (siteId: string, load: () => Promise<Website>) => {
    const pending =
      asking.get(siteId) ??
      load()
        .then((website) => {
          kept.set(siteId, { website, at: now() });

          return website;
        })
        .finally(() => asking.delete(siteId));

    asking.set(siteId, pending);

    return pending;
  };

  return async (siteId: string, load: () => Promise<Website>) => {
    const hit = kept.get(siteId);

    if (hit && now() - hit.at < KEEP_MS) return hit.website;

    try {
      return await ask(siteId, load);
    } catch (error) {
      if (hit && now() - hit.at < STALE_MS) {
        logger.warn({ err: error, site: siteId }, 'TMS did not answer: the website as last known');

        return hit.website;
      }

      throw error;
    }
  };
};

export type WebsiteCache = ReturnType<typeof websiteCache>;

/** The member's preview link, as the visitor's browser keeps it: sealed, for this site only. */
const PREVIEW_COOKIE = 'tms_preview';

/** A preview link lasts an hour in TMS; the cookie no longer. */
const PREVIEW_SECONDS = 3600;

const TOKEN = /^[\w-]{20,100}$/;

/** A preview token as a member's link carries it; anything else is no token. */
export const previewToken = (value: unknown) =>
  typeof value === 'string' && TOKEN.test(value) ? value : null;

const cookieValue = (header: string | undefined, name: string) =>
  header
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);

/** The preview token this browser keeps for the site, or null. */
export const previewOf = (cookieHeader: string | undefined, vault: Vault) => {
  const sealed = cookieValue(cookieHeader, PREVIEW_COOKIE);

  return sealed ? previewToken(vault.open(sealed)) : null;
};

/** The cookie that keeps a preview for the hour its link lasts, or ends it (`token` null). */
export const previewCookie = (secure: boolean, vault: Vault, token: string | null) =>
  [
    `${PREVIEW_COOKIE}=${token ? vault.seal(token) : ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${token ? PREVIEW_SECONDS : 0}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');

/** TMS refused the preview: its link lapsed, was another site's, or never was. */
export const previewEnded = (error: unknown) =>
  error instanceof ORPCError &&
  (error.status === 404 || error.status === 403 || error.status === 400);
