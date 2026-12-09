import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { z } from 'zod';

// The one file that reads the environment: the site list's path, each site's secret key, the
// secret that seals checkout cookies, the port and the address to listen on. Everything else gets them from here, checked.
// The site list holds only what the server needs; a company's branding comes from TMS.

/** A secret that never prints: logs, JSON and `util.inspect` show `[secret]`. */
interface Secret {
  reveal: () => string;
  toJSON: () => string;
  toString: () => string;
  [inspect.custom]: () => string;
}

const secret = (value: string): Secret => ({
  reveal: () => value,
  toJSON: () => '[secret]',
  toString: () => '[secret]',
  [inspect.custom]: () => '[secret]',
});

/** An origin as browsers send it: scheme, host and port, no path; lower case. */
const Origin = z
  .url({ protocol: /^https?$/ })
  .transform((value) => new URL(value))
  .refine((url) => url.pathname === '/' && !url.search && !url.hash && !url.username, {
    message: 'An origin has no path, query or credentials: https://tours.example.mn',
  })
  .transform((url) => url.origin);

const HttpUrl = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ''));

/**
 * A site as the server must know it: where it answers and how it reaches core and TMS. What the
 * company shows (name, colours, languages, words, contact) is its own, in TMS › Settings › Website.
 */
const SiteEntry = z.strictObject({
  /** A short name for logs and caches: `gobi-tours`. */
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  /** Where the site answers; the same addresses as its portal's web addresses in core. */
  origins: z.array(Origin).min(1),
  /** Core, which trades the portal key for a token. */
  coreUrl: HttpUrl,
  /** TMS, which serves `/portal/v1`. */
  tmsUrl: HttpUrl,
  /** The portal's publishable key (`erxpk_…`), which the browser may hold. */
  publishableKey: z.string().startsWith('erxpk_'),
  /** The environment variable with the portal's secret key (`erxp_…`), never in this file. */
  secretKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
});

const SiteList = z
  .object({
    /**
     * The reverse proxies in front of this server, as `proxy-addr` names them (`loopback`,
     * `10.0.0.0/8`). Only their `X-Forwarded-For` is read; empty: the socket's address.
     */
    trustedProxies: z.array(z.string().min(1)).default([]),
    sites: z.array(SiteEntry).min(1),
  })
  .superRefine((list, ctx) => {
    const seen = new Map<string, string>();

    for (const site of list.sites) {
      for (const origin of site.origins) {
        const host = new URL(origin).host;
        const other = seen.get(host);

        if (other)
          ctx.addIssue({ code: 'custom', message: `${host} is both ${other}’s and ${site.id}’s` });

        seen.set(host, site.id);
      }
    }

    if (new Set(list.sites.map((site) => site.id)).size !== list.sites.length)
      ctx.addIssue({ code: 'custom', message: 'Each site needs its own id' });
  });

type SiteEntry = z.infer<typeof SiteEntry>;

/** A site as the server holds it: its entry, with its secret key read from the environment. */
export type Site = Omit<SiteEntry, 'secretKeyEnv'> & { secretKey: Secret };

export interface SiteConfig {
  trustedProxies: string[];
  sites: Site[];
  /** Seals each visitor's checkout cookie (`SITE_COOKIE_SECRET`): their guest keys ride in it. */
  cookieSecret: Secret;
  /** The address to listen on (`SITE_HOST`), such as `127.0.0.1`; every address when unset. */
  host: string | undefined;
}

/** At least 32 random characters: `openssl rand -base64 32`. */
const COOKIE_SECRET_LENGTH = 32;

/** An IP address of this machine's, so the server can listen on loopback only. */
const Host = z.union([z.ipv4(), z.ipv6()]);

/**
 * Parses a site list and reads each site's secret key, and the cookie secret, from `env`; throws
 * on any problem.
 */
export const parseSiteConfig = (
  text: string,
  env: Record<string, string | undefined>,
): SiteConfig => {
  const list = SiteList.parse(JSON.parse(text));
  const cookieSecret = env.SITE_COOKIE_SECRET ?? '';

  if (cookieSecret.length < COOKIE_SECRET_LENGTH) {
    throw new Error(
      `Set SITE_COOKIE_SECRET to at least ${COOKIE_SECRET_LENGTH} random characters (docs/site.md)`,
    );
  }

  const host = env.SITE_HOST ? Host.safeParse(env.SITE_HOST) : undefined;

  if (host && !host.success) {
    throw new Error(
      'Set SITE_HOST to an IP address to listen on, such as 127.0.0.1 (docs/site.md)',
    );
  }

  return {
    trustedProxies: list.trustedProxies,
    cookieSecret: secret(cookieSecret),
    host: host?.data,
    sites: list.sites.map(({ secretKeyEnv, ...site }) => {
      const value = env[secretKeyEnv];

      if (!value?.startsWith('erxp_')) {
        throw new Error(`${site.id}: set ${secretKeyEnv} to the portal's secret key (erxp_…)`);
      }

      return { ...site, secretKey: secret(value) };
    }),
  };
};

/** The site list at `SITE_CONFIG`, with secrets from the environment. */
export const loadSiteConfig = (): SiteConfig => {
  const path = process.env.SITE_CONFIG;

  if (!path) throw new Error('Set SITE_CONFIG to the site list (docs/site.md)');

  return parseSiteConfig(readFileSync(path, 'utf8'), process.env);
};

export const port = () => Number(process.env.PORT ?? 4100);

/** pino's level: `info` unless `LOG_LEVEL` says otherwise (`silent` in tests). */
export const logLevel = () => process.env.LOG_LEVEL ?? 'info';
