import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type ServerResponse,
} from 'node:http';
import { z } from 'zod';
import type { Website } from '../../app/context.ts';

/**
 * A company in the stand-in: its secret key, the token core gives for it, its tours, the website
 * it published in TMS, and a member's preview link to its draft while one is open.
 */
export interface Company {
  secretKey: string;
  token: string;
  tours: { id: string; name: string; summary: string; durationDays: number }[];
  website: Website;
  preview?: { token: string; draft: Partial<Website> };
}

const none = { mn: '', en: '' };

/** A published website as TMS's portal API answers it: the default colours, nothing else said. */
export const websiteView = (name: string, own: Partial<Website> = {}): Website => ({
  status: 'published',
  version: `v-${name.length}`,
  name,
  languages: ['mn', 'en'],
  defaultLanguage: 'mn',
  colours: { primary: '#1d4ed8', accent: '#0f766e' },
  logo: null,
  favicon: null,
  hero: null,
  headline: none,
  intro: none,
  about: none,
  footer: none,
  seoTitle: none,
  seoDescription: none,
  address: none,
  email: '',
  phone: '',
  social: { facebook: '', instagram: '', youtube: '', tiktok: '', x: '' },
  legal: { terms: '', privacy: '', booking: '' },
  featuredTourIds: [],
  destinations: [],
  ...own,
});

/**
 * `/portal/v1/site/website`: the published website, or with a preview token the member's draft;
 * a token that isn't the company's open one has ended (404). Only a secret key opens a preview,
 * and the site server holds nothing else.
 */
const websiteAnswer = (company: Company, preview: string | null) => {
  if (!preview) return { status: 200, body: company.website };

  if (company.preview?.token !== preview) return { status: 404, body: { code: 'NOT_FOUND' } };

  return {
    status: 200,
    body: { ...company.website, ...company.preview.draft, status: 'preview' },
  };
};

/** What TMS heard: the token and the visitor's address each call named. */
interface Heard {
  token: string | undefined;
  visitor: string | undefined;
  path: string;
  query: string;
}

const Trade = z.object({ key: z.string() });

/** A tour as the portal API lists it: the stand-in's words, and no price, dates or pictures. */
const listed = (tour: Company['tours'][number]) => ({
  ...tour,
  destinations: [],
  category: '',
  market: 'inbound',
  scheduling: 'scheduled',
  pricingMode: 'per_person',
  images: [],
  fromPrice: null,
  nextDeparture: null,
  departuresWithSeats: 0,
});

/** What the portal API answers this company at `path`. */
const portalAnswer = (company: Company, path: string) => {
  if (path === '/portal/v1/tours') {
    return { items: company.tours.map(listed), nextCursor: null, total: company.tours.length };
  }

  if (path === '/portal/v1/tours/facets') {
    return {
      total: company.tours.length,
      destinations: [],
      categories: [],
      markets: [],
      months: [],
      durationDays: null,
    };
  }

  if (path === '/portal/v1/departures') return { items: [], nextCursor: null };

  return {
    channelName: 'Website',
    timezone: 'UTC',
    today: '2026-11-29',
    contentLanguage: 'mn',
  };
};

const listening = async (server: ReturnType<typeof createServer>) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  return `http://127.0.0.1:${address.port}`;
};

const readAll = async (stream: AsyncIterable<Buffer>) => {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) chunks.push(chunk);

  return Buffer.concat(chunks).toString('utf8');
};

/** A portal call as the stand-in heard it, for a route a test answers itself. */
export interface Call {
  method: string;
  path: string;
  company: Company;
  headers: IncomingHttpHeaders;
  body: unknown;
}

/** A test's own answer to a portal call, or undefined to leave it to the catalogue's. */
export type Routes = (call: Call) => { status: number; body: unknown } | undefined;

/**
 * Core's token trade and TMS's `/portal/v1/tours`, for the companies given: a secret key gets its
 * company's token, and a token gets its company's tours. `down` makes TMS answer 503. `routes`
 * answers the calls a test stands in for itself, such as booking.
 */
export const standIns = async (companies: Company[], routes: Routes = () => undefined) => {
  const heard: Heard[] = [];
  const trades: string[] = [];
  const state = { down: false };

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');

    if (req.method === 'POST' && url.pathname === '/core/v1/portal-auth/token') {
      const { key } = Trade.parse(JSON.parse(await readAll(req)));
      const company = companies.find((one) => one.secretKey === key);

      trades.push(key);
      res.setHeader('content-type', 'application/json');
      res.statusCode = company ? 200 : 401;
      res.end(
        JSON.stringify(
          company ? { accessToken: company.token, expiresIn: 900, portalId: 'portal' } : {},
        ),
      );

      return;
    }

    // TMS's portal API, and core's customer sign-in and account routes, as the portal's token.
    if (url.pathname.startsWith('/portal/v1/') || url.pathname.startsWith('/core/v1/portal/')) {
      const token = header(req.headers, 'x-portal-token');

      heard.push({
        token,
        visitor: header(req.headers, 'x-visitor-ip'),
        path: url.pathname,
        query: url.search,
      });

      const company = companies.find((one) => one.token === token);
      const text = req.method === 'GET' ? '' : await readAll(req);
      const sent: unknown = text.startsWith('{') ? JSON.parse(text) : null;

      const own =
        company && !state.down
          ? routes({
              method: req.method ?? 'GET',
              path: url.pathname,
              company,
              headers: req.headers,
              body: sent,
            })
          : undefined;

      res.setHeader('content-type', 'application/json');

      const shown =
        own ??
        (company && !state.down && url.pathname === '/portal/v1/site/website'
          ? websiteAnswer(company, url.searchParams.get('preview'))
          : undefined);

      if (shown) {
        res.statusCode = shown.status;
        res.end(JSON.stringify(shown.body));

        return;
      }

      res.statusCode = state.down ? 503 : company ? 200 : 401;
      res.end(
        JSON.stringify(
          company && !state.down
            ? portalAnswer(company, url.pathname)
            : { code: state.down ? 'SERVICE_UNAVAILABLE' : 'UNAUTHORIZED' },
        ),
      );

      return;
    }

    res.statusCode = 404;
    res.end();
  };

  const server = createServer((req, res) => {
    answer(req, res).catch((error: unknown) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });

  const url = await listening(server);

  return { url, heard, trades, state, close: () => server.close() };
};

export const header = (headers: IncomingHttpHeaders, name: string) => {
  const value = headers[name];

  return Array.isArray(value) ? value.join(',') : value;
};

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
}

/**
 * A request to `base` naming `host`, as a browser on that site would send it; with `body`, a POST
 * of it: as JSON, as the checkout's steps send theirs, or as a form (`URLSearchParams`).
 */
export const visit = async (
  base: string,
  host: string,
  path: string,
  headers: Record<string, string> = {},
  body?: unknown,
): Promise<Answer> => {
  const target = new URL(path, base);
  const form = body instanceof URLSearchParams;
  const sent = body === undefined ? undefined : form ? body.toString() : JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const asked = request(
      target,
      {
        method: sent === undefined ? 'GET' : 'POST',
        headers: {
          host,
          'accept-language': 'mn',
          ...(sent !== undefined && {
            'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
          }),
          ...headers,
        },
      },
      (res) => {
        readAll(res).then(
          (text) => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }),
          reject,
        );
      },
    );

    asked.on('error', reject);
    asked.end(sent);
  });
};
