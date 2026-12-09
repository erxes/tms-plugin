import { ORPCError } from '@orpc/client';
import express, { type Request, type Response } from 'express';
import type { PublicSite, Website } from '../app/context.ts';
import type { Resolved } from './hosts.ts';
import { logger } from './logger.ts';
import type { Kept, SessionKeeper } from './session.ts';
import { type PortalTokens, tmsFor } from './tms.ts';
import type { Vault } from './vault.ts';
import {
  previewCookie,
  previewEnded,
  previewOf,
  previewToken,
  type WebsiteCache,
} from './website.ts';

// What runs for each request before the pages: which site, whose session, which version of the
// company's website; and the member's preview links.

/** What the request steps share: each request's site, session and website, kept per request. */
export interface Steps {
  resolved: WeakMap<Request, Resolved>;
  visitorOf: (req: Request) => string;
  vaults: Map<string, Vault>;
  tokens: PortalTokens;
  sessions: WeakMap<Request, Kept & { ended: boolean }>;
  keep: SessionKeeper;
  websites: WeakMap<Request, PublicSite>;
  published: WebsiteCache;
}

/**
 * What the browser may know of the site: the company's website from TMS, where this site answers,
 * and whether a member is previewing a draft. The site list's keys and addresses never ride along.
 */
const publicOf = ({ site, origin }: Resolved, website: Website, preview: boolean): PublicSite => {
  const { status: _status, ...shown } = website;

  return { ...shown, id: site.id, origin, preview };
};

const unavailable = (res: Response) => {
  res
    .status(503)
    .set({ 'Cache-Control': 'no-store', 'Retry-After': '30' })
    .type('text/plain')
    .send('This website is not available right now. Try again in a moment.');
};

/**
 * The company's website for this request: the published version, kept per site; or, while the
 * browser keeps a member's preview link, the draft, asked for every page and kept by no one. A
 * lapsed preview ends, and the published version shows.
 */
export const websiteStep =
  ({ resolved, visitorOf, vaults, tokens, websites, published }: Steps) =>
  async (req: Request, res: Response, next: () => void) => {
    const found = resolved.get(req);
    const vault = found && vaults.get(found.site.id);

    if (!found || !vault) throw new Error('The host check runs before the website');

    const tms = tmsFor(found.site, tokens, visitorOf(req));
    const preview = previewOf(req.headers.cookie, vault);

    try {
      if (preview) {
        try {
          const draft = await tms.website({ preview });

          res.set('Cache-Control', 'private, no-store');
          websites.set(req, publicOf(found, draft, true));
          next();

          return;
        } catch (error) {
          if (!previewEnded(error)) throw error;

          res.append('Set-Cookie', previewCookie(found.origin.startsWith('https:'), vault, null));
        }
      }

      const website = await published(found.site.id, () => tms.website({}));

      websites.set(req, publicOf(found, website, false));
      next();
    } catch (error) {
      logger.error({ err: error, site: found.site.id }, 'TMS did not answer: the website');
      unavailable(res);
    }
  };

/**
 * `/site-preview?token=…`: a member's preview link from TMS › Settings › Website. The token is
 * checked at TMS, kept in a sealed cookie for this site, and the address with it is left at once.
 * `/site-preview/end` goes back to what visitors see.
 */
export const previewRoutes = ({ resolved, visitorOf, vaults, tokens }: Steps) => {
  const router = express.Router();

  // The token never leaves in a Referer, and no cache keeps these answers.
  router.use('/site-preview', (_req, res, next) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    next();
  });

  router.get('/site-preview/end', (req, res) => {
    const found = resolved.get(req);
    const vault = found && vaults.get(found.site.id);

    if (found && vault) {
      res.append('Set-Cookie', previewCookie(found.origin.startsWith('https:'), vault, null));
    }

    res.redirect(303, '/');
  });

  router.get('/site-preview', async (req, res) => {
    const found = resolved.get(req);
    const vault = found && vaults.get(found.site.id);
    const token = previewToken(req.query.token);

    if (!found || !vault) throw new Error('The host check runs before the preview');

    try {
      if (!token) throw new ORPCError('BAD_REQUEST', { status: 400 });

      const draft = await tmsFor(found.site, tokens, visitorOf(req)).website({ preview: token });

      res.append('Set-Cookie', previewCookie(found.origin.startsWith('https:'), vault, token));
      res.redirect(303, `/${draft.defaultLanguage}`);
    } catch (error) {
      if (!previewEnded(error)) {
        logger.error({ err: error, site: found.site.id }, 'TMS did not answer: a preview');
        unavailable(res);

        return;
      }

      res
        .status(410)
        .type('text/plain')
        .send('This preview link has ended. Make a new one in TMS › Settings › Website.');
    }
  });

  return router;
};
