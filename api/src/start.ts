import { config } from '#/config.ts';
import { core, manifest } from '#/core.ts';
import { pool } from '#/db/client.ts';
import { pendingMigrations, runMigrations } from '#/db/migrate.ts';
import { logger } from '#/logger.ts';
import { createApp } from '#/server.ts';

/** Core installs it automatically in development and self-hosted (PLUGINS_AUTO_INSTALL). */
const register = async () => {
  try {
    return await core.registerManifest(manifest);
  } catch (error) {
    throw new Error(
      `core at ${config.coreUrl} did not take the manifest: check CORE_URL and PLUGIN_SECRET, and that core is up`,
      { cause: error },
    );
  }
};

/**
 * Applies pending migrations, the way a deployment starts. In development the watcher restarts
 * the API on every save, while a migration may still be half written, so `pnpm dev:api` applies
 * none: it stops and names them, and `pnpm db:migrate` applies them once they are finished.
 */
const migrate = async (apply: boolean) => {
  if (apply) {
    const applied = await runMigrations();

    if (applied.length) logger.info({ applied }, 'applied migrations');

    return;
  }

  const pending = await pendingMigrations();

  if (pending.length) {
    throw new Error(
      `Migrations not applied: ${pending.join(', ')}. Once they are finished, run pnpm db:migrate, then save a file or restart pnpm dev:api.`,
    );
  }
};

export const start = async ({ applyMigrations }: { applyMigrations: boolean }) => {
  await migrate(applyMigrations);

  const { warnings } = await register();

  for (const warning of warnings) logger.warn({ warning }, 'manifest');

  const server = createApp().listen({ port: config.port, host: config.host }, () => {
    logger.info(`API on ${config.publicUrl}, UI entry ${manifest.ui.entry}`);
  });

  const stop = () => server.close(() => void pool.end());

  process.once('SIGTERM', stop);

  process.once('SIGINT', stop);
};

/** Like core: a failed start logs why and exits, and the container restarts it. */
export const startOrExit = (options: { applyMigrations: boolean }) =>
  start(options).catch((error: unknown) => {
    logger.fatal({ err: error }, 'failed to start');
    process.exit(1);
  });
