import { startOrExit } from '#/start.ts';

// `pnpm dev:api`: the watcher restarts on every save, so migrations wait for `pnpm db:migrate`.
await startOrExit({ applyMigrations: false });
