import { createServer as createHttpServer } from 'node:http';
import express from 'express';
import { createServer } from 'vite';
import type { createSite as CreateSite } from './app.ts';
import { loadSiteConfig, port } from './config.ts';
import { siteFinder } from './hosts.ts';
import { siteThrough } from './load.ts';
import { logger } from './logger.ts';
import { portalTokens } from './tms.ts';

// Development: Vite serves the code with hot reload, and server/app.ts runs through Vite, so the
// server and the routes share one module graph, as in production.
const config = loadSiteConfig();
const tokens = portalTokens();
const known = siteFinder(config);

const vite = await createServer({
  server: {
    middlewareMode: true,
    allowedHosts: config.sites.flatMap((site) =>
      site.origins.map((origin) => new URL(origin).hostname),
    ),
  },
});

const sites = new WeakMap<typeof CreateSite, ReturnType<typeof CreateSite>>();

const app = express();

app.disable('x-powered-by');

// Vite's files only for a site's own hosts; the site's check answers everything else.
app.use((req, res, next) => {
  if (known(req.headers.host)) vite.middlewares(req, res, next);
  else next();
});

app.use(async (req, res, next) => {
  try {
    const createSite = await siteThrough(vite);
    const site = sites.get(createSite) ?? createSite(config, { production: false, tokens });

    sites.set(createSite, site);
    site(req, res, next);
  } catch (error) {
    if (error instanceof Error) vite.ssrFixStacktrace(error);
    next(error);
  }
});

createHttpServer(app).listen({ port: port(), host: config.host }, () => {
  logger.info(
    {
      host: config.host ?? 'every address',
      port: port(),
      sites: config.sites.map((site) => ({ id: site.id, origins: site.origins })),
    },
    'the website development server is listening',
  );
});
