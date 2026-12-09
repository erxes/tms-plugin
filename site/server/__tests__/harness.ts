import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll } from 'vite-plus/test';
import { parseSiteConfig } from '../config.ts';
import { siteThrough } from '../load.ts';
import { portalTokens } from '../tms.ts';
import { type Company, type Routes, standIns, websiteView } from './stand-ins.ts';

// The website server as browsers reach it: two companies on their own hosts, in front of stand-ins
// for core's token trade and TMS's portal API. The pages render on the server, in production mode.

export const GOBI: Company = {
  secretKey: 'erxp_gobi_secret_never_shown_1',
  token: 'gobi-portal-token-never-shown',
  tours: [{ id: 'g1', name: 'Gobi dunes', summary: 'Sand and camels', durationDays: 5 }],
  website: websiteView('Gobi Tours LLC', {
    colours: { primary: '#b45309', accent: '#0f766e' },
    headline: { mn: 'Говь руу хамт', en: 'To the Gobi together' },
    email: 'hello@gobi.example',
  }),
};

export const STEPPE: Company = {
  secretKey: 'erxp_steppe_secret_never_shown_2',
  token: 'steppe-portal-token-never-shown',
  tours: [{ id: 's1', name: 'Steppe riding', summary: 'Horses', durationDays: 3 }],
  website: websiteView('Steppe Trails', {
    languages: ['en'],
    defaultLanguage: 'en',
    colours: { primary: '#1d4ed8', accent: '#facc15' },
  }),
};

export const SECRETS = [GOBI.secretKey, STEPPE.secretKey, GOBI.token, STEPPE.token];

export const GOBI_HOST = 'gobi.localhost:4100';
export const STEPPE_HOST = 'steppe.localhost:4100';

/** Gobi's https address: a proxy on it ends TLS, so this server hears plain http. */
export const GOBI_TLS_HOST = 'tours.gobi.localhost';

const siteList = (upstreamUrl: string, trustedProxies: string[]) =>
  JSON.stringify({
    trustedProxies,
    sites: [
      {
        id: 'gobi',
        origins: [`http://${GOBI_HOST}`, `https://${GOBI_TLS_HOST}`],
        coreUrl: upstreamUrl,
        tmsUrl: upstreamUrl,
        publishableKey: 'erxpk_gobi',
        secretKeyEnv: 'GOBI_SECRET',
      },
      {
        id: 'steppe',
        origins: [`http://${STEPPE_HOST}`],
        coreUrl: upstreamUrl,
        tmsUrl: upstreamUrl,
        publishableKey: 'erxpk_steppe',
        secretKeyEnv: 'STEPPE_SECRET',
      },
    ],
  });

const listen = async (
  app: { listen: (port: number, host: string, done: () => void) => Server },
  servers: Server[],
) =>
  new Promise<string>((done) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();

      if (address && typeof address !== 'string') done(`http://127.0.0.1:${address.port}`);
    });

    servers.push(server);
  });

/**
 * The two companies' sites, in front of stand-ins that answer `routes` as a test's own; one
 * server reads the socket's address, the other sits behind a proxy on this machine.
 */
export const sitesUnderTest = (routes?: Routes) => {
  const live: { upstream?: Awaited<ReturnType<typeof standIns>>; vite?: ViteDevServer } = {};
  const servers: Server[] = [];
  const at = { direct: '', proxied: '' };

  beforeAll(async () => {
    live.upstream = await standIns([GOBI, STEPPE], routes);
    live.vite = await createServer({
      root: resolve(import.meta.dirname, '../..'),
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });

    const createSite = await siteThrough(live.vite);

    const env = {
      GOBI_SECRET: GOBI.secretKey,
      STEPPE_SECRET: STEPPE.secretKey,
      SITE_COOKIE_SECRET: 'the-test-cookie-secret-of-32-characters',
    };

    const tokens = portalTokens();

    at.direct = await listen(
      createSite(parseSiteConfig(siteList(live.upstream.url, []), env), {
        production: true,
        tokens,
      }),
      servers,
    );
    // The same sites behind a proxy on this machine, whose X-Forwarded-For is believed.
    at.proxied = await listen(
      createSite(parseSiteConfig(siteList(live.upstream.url, ['loopback']), env), {
        production: true,
        tokens,
      }),
      servers,
    );
  }, 60_000);

  afterAll(async () => {
    for (const server of servers) server.close();
    live.upstream?.close();
    await live.vite?.close();
  });

  const upstream = () => {
    if (!live.upstream) throw new Error('The stand-ins start before the tests');

    return live.upstream;
  };

  return { at, upstream };
};
