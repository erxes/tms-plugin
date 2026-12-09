import type { IncomingMessage } from 'node:http';
import proxyAddr from 'proxy-addr';
import type { Site, SiteConfig } from './config.ts';

/** The site a request is for, by its `Host` header and nothing else. */
export interface Resolved {
  site: Site;
  /** The configured origin the host belongs to: its scheme is the site's, never a header's. */
  origin: string;
}

/**
 * Finds sites by the `Host` header. `X-Forwarded-Host` is never read: a proxy in front keeps the
 * visitor's `Host` (docs/site.md), so a forged header can't pick another company's site.
 */
export const siteFinder = (config: SiteConfig) => {
  const byHost = new Map<string, Resolved>();

  for (const site of config.sites) {
    for (const origin of site.origins) byHost.set(new URL(origin).host, { site, origin });
  }

  return (host: string | undefined): Resolved | undefined =>
    host ? byHost.get(host.trim().toLowerCase()) : undefined;
};

/**
 * The visitor's address: the socket's, or, behind the configured proxies only, the nearest
 * address in `X-Forwarded-For` that is not one of them. A visitor's own `X-Forwarded-For` or
 * `X-Visitor-Ip` is never believed.
 */
export const visitorAddress = (config: SiteConfig) => {
  const trusted = proxyAddr.compile(config.trustedProxies);

  return (req: IncomingMessage) => proxyAddr(req, trusted);
};
