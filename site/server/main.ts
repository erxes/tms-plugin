import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadSiteConfig, port } from './config.ts';
import { createSite } from './app.ts';
import { logger } from './logger.ts';

// The production server: `node build/server/index.js` after `pnpm --filter @tms/site build`.
const config = loadSiteConfig();
const assets = fileURLToPath(new URL('../client', import.meta.url));

createServer(createSite(config, { assets, production: true })).listen(
  { port: port(), host: config.host },
  () => {
    logger.info(
      {
        host: config.host ?? 'every address',
        port: port(),
        sites: config.sites.map((site) => ({ id: site.id, origins: site.origins })),
      },
      'the website server is listening',
    );
  },
);
