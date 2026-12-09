import { startOrExit } from '#/start.ts';

// A deployment applies pending migrations as it starts.
await startOrExit({ applyMigrations: true });
