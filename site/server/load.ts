import type { ViteDevServer } from 'vite';
import type { createSite as CreateSite } from './app.ts';

type AppModule = { createSite: typeof CreateSite };

const isAppModule = (loaded: Record<string, unknown>): loaded is AppModule =>
  typeof loaded.createSite === 'function';

/**
 * `createSite` from server/app.ts as Vite runs it, so the server and the routes share one module
 * graph (and one request context) in development, as the bundle does in production.
 */
export const siteThrough = async (vite: ViteDevServer) => {
  const loaded = await vite.ssrLoadModule('./server/app.ts');

  if (!isAppModule(loaded)) throw new Error('server/app.ts must export createSite');

  return loaded.createSite;
};
