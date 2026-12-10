import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createRequestHandler } from '@react-router/express';
import express, { type Request, type Response } from 'express';
import { RouterContextProvider } from 'react-router';
import { type PublicSite, siteContext } from '../app/context.ts';
import type { SiteConfig } from './config.ts';
import { type Resolved, siteFinder, visitorAddress } from './hosts.ts';
import { logger } from './logger.ts';
import { coreFor } from './core.ts';
import { type Kept, sessionCookie, sessionKeeper, sessionOf } from './session.ts';
import {
  type CatalogueCache,
  catalogueCache,
  bookingImageFor,
  guestFor,
  type PortalTokens,
  portalTokens,
  tmsFor,
} from './tms.ts';
import { type Vault, vaultFor } from './vault.ts';
import { previewRoutes, type Steps, websiteStep } from './steps.ts';
import { websiteCache } from './website.ts';

/**
 * The browser runs only this response's scripts and styles. Pictures may come from TMS, core and
 * the file storage they redirect to; the site calls no other server from the browser yet.
 */
const securityHeaders = (res: Response, { origin }: Resolved, nonce: string) => {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      `style-src 'self' 'nonce-${nonce}'`,
      // Pictures come from TMS's addresses, which redirect to core's signed file links or to a
      // bucket. A site on plain http (local development) takes them over http too.
      `img-src 'self' data: https:${origin.startsWith('https:') ? '' : ' http:'}`,
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    ...(origin.startsWith('https:') && { 'Strict-Transport-Security': 'max-age=31536000' }),
  });
};

/**
 * The traveller's session, renewed before its access token lapses; a session core ended is
 * cleared, and the pages say so.
 */
const sessionStep =
  ({ resolved, visitorOf, vaults, tokens, sessions, keep }: Steps) =>
  async (req: Request, res: Response, next: () => void) => {
    const found = resolved.get(req);
    const vault = found && vaults.get(found.site.id);
    const session = vault ? sessionOf(req.headers.cookie, vault) : null;

    // A page can name the signed-in traveller: shared caches keep none, and none mixes visitors.
    res.append('Vary', 'Cookie');

    if (session) res.set('Cache-Control', 'private, no-store');

    if (!found || !vault || !session) {
      sessions.set(req, { session: null, changed: false, ended: false });
      next();

      return;
    }

    const core = coreFor(
      found.site,
      tokens,
      { address: visitorOf(req), userAgent: req.headers['user-agent'] },
      () => null,
    );

    const kept = await keep(session, async (refreshToken) => core.auth.refresh({ refreshToken }));

    if (kept.changed) {
      res.append(
        'Set-Cookie',
        sessionCookie(found.origin.startsWith('https:'), vault, kept.session),
      );
    }

    sessions.set(req, { ...kept, ended: kept.session === null });
    next();
  };

/** A booking's receipt document (`routes/receipt.ts`), served under its own, sandboxed policy. */
const RECEIPT = /^\/[a-z]{2}\/account\/bookings\/[^/]+\/receipts\/[^/]+$/;

/** The pages' context for a request: its site, TMS and core as that site, and the session. */
const pageContext =
  (
    { resolved, websites, visitorOf, vaults, tokens, sessions }: Steps,
    cache: CatalogueCache,
    production: boolean,
  ) =>
  (req: Request, res: Response) => {
    const found = resolved.get(req);
    const site = websites.get(req);

    if (!found || !site) throw new Error('The host and website steps run before the pages');

    const nonce = randomBytes(16).toString('base64');

    // A receipt is a document of core's, which answers with a policy of its own (sandboxed).
    if (production && !RECEIPT.test(req.path)) securityHeaders(res, found, nonce);

    const context = new RouterContextProvider();

    const visitor = visitorOf(req);
    const vault = vaults.get(found.site.id);

    if (!vault) throw new Error('Every site has its vault');

    const { session = null, ended = false } = sessions.get(req) ?? {};
    const bearer = () => session?.accessToken ?? null;

    context.set(siteContext, {
      site,
      tms: tmsFor(found.site, tokens, visitor, cache),
      guest: guestFor(found.site, tokens, visitor, bearer),
      bookingImage: bookingImageFor(found.site, tokens, visitor, bearer),
      core: coreFor(
        found.site,
        tokens,
        { address: visitor, userAgent: req.headers['user-agent'] },
        bearer,
      ),
      customer: session && { id: session.customerId, name: session.name },
      session,
      sessionEnded: ended,
      secure: found.origin.startsWith('https:'),
      vault,
      nonce,
    });

    return context;
  };

export interface SiteOptions {
  /** The built browser files (`build/client`); development serves them through Vite instead. */
  assets?: string;
  /** Production sends the Content-Security-Policy; Vite's development scripts need inline code. */
  production: boolean;
  tokens?: PortalTokens;
}

/**
 * The website server for every site in `config`: a request whose `Host` names none of them gets
 * 421 and nothing else; the others render that site's pages, calling TMS as that site.
 */
export const createSite = (config: SiteConfig, options: SiteOptions) => {
  const find = siteFinder(config);
  const visitorOf = visitorAddress(config);
  const tokens = options.tokens ?? portalTokens();
  const resolved = new WeakMap<Request, Resolved>();
  const sessions = new WeakMap<Request, Kept & { ended: boolean }>();
  const keep = sessionKeeper();
  const websites = new WeakMap<Request, PublicSite>();
  const published = websiteCache();

  const vaults = new Map<string, Vault>(
    config.sites.map((site) => [site.id, vaultFor(config.cookieSecret.reveal(), site.id)]),
  );

  const app = express();

  app.disable('x-powered-by');

  // For a load balancer: no site, no data.
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use((req, res, next) => {
    const found = find(req.headers.host);

    if (!found) {
      logger.warn({ host: req.headers.host }, 'a request for a host no site names');
      res.status(421).set('Cache-Control', 'no-store').type('text/plain').send('Unknown site');

      return;
    }

    resolved.set(req, found);
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  if (options.assets) {
    app.use(
      '/assets',
      express.static(join(options.assets, 'assets'), {
        immutable: true,
        maxAge: '1y',
        index: false,
      }),
    );
    app.use(express.static(options.assets, { maxAge: '1h', index: false }));
  }

  const steps: Steps = { resolved, visitorOf, vaults, tokens, sessions, keep, websites, published };

  app.use(previewRoutes(steps));
  app.use(sessionStep(steps));
  app.use(websiteStep(steps));

  app.use(
    createRequestHandler({
      build: () => import('virtual:react-router/server-build'),
      getLoadContext: pageContext(steps, catalogueCache(), options.production),
    }),
  );

  return app;
};
