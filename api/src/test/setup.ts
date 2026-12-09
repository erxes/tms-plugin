import { afterAll, vi } from 'vite-plus/test';
import type * as CoreModule from '#/core.ts';
import type * as Sdk from '@erxes/plugin-sdk';
import { installStandIns, throwawayDatabase } from './databases.ts';

vi.mock('#/core.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof CoreModule>()),
  core: (await import('./fake-core.ts')).fakeCore,
}));

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const { PluginJobDelivery } = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | null | undefined, body: string) =>
      authorization === 'Bearer core'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
    verifyCoreJob: (authorization: string | null | undefined, body: string) =>
      authorization === 'Bearer core'
        ? Promise.resolve(PluginJobDelivery.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

// Runs before each test file: a throwaway database migrated from drizzle/.
const database = await throwawayDatabase();

await installStandIns(database.adminUrl);

process.env.DATA_URL = database.url;

const { runMigrations } = await import('#/db/migrate.ts');

await runMigrations();

afterAll(async () => {
  const { pool } = await import('#/db/client.ts');

  await pool.end();
  await database.drop();
});
