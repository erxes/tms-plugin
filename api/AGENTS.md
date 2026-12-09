# api

Node 26 runs the TypeScript directly; imports carry `.ts` and `#/` is `src/`.

- `src/main.ts` starts in this order: migrations, `core.registerManifest(manifest)`,
  then the server. `pnpm dev:api` starts `src/dev.ts` instead, which applies no
  migration: with one pending it stops and names it, so a half-written migration
  never runs. Finish it, then `pnpm db:migrate`.
- `pnpm dev:api` restarts when a file the API imports, or `.env`, changes
  (`node --watch`). Don't use `--watch-path`: with `--env-file` it also watches
  everything under the env file's folder, the repo root, so `.git`, builds and
  e2e output restart it. Core installs the plugin itself in development
  (`PLUGINS_AUTO_INSTALL`).
- `src/core.ts` holds the core client and the manifest. Every permission, event
  and kind in the manifest starts with `tms.`. A new scope waits for the
  owner's approval, so ask for one only when a procedure needs it.
- `src/server.ts` verifies the session token on `/api/rpc/*` and `/api/member/v1/*`
  (the same procedures as REST, documented at `/api/openapi/member.json`) and hands
  procedures `context.member` (`PluginMember`: `orgId`, `userId`, `can()`,
  `canChange()`).
- `src/public` is the REST API for sales channels at `/public/v1`. `http.ts`
  checks the portal token (`verifyPortalToken`) or a traveller's customer token,
  and `caller.ts` turns the portal's channel into a member whose permissions are
  the channel's `portalScopes`;
  build its procedures on `fetches(scope)` or `changes(scope)` in `orpc.ts`
  there, and call the same services the member procedures call.
- `src/orpc.ts`: build every procedure on `reads(action)` or `writes(action)`.
  Both check the permission and run the handler in `withOrg(member.orgId)`, so
  row-level security shows `context.tx` one organisation's rows. Queries carry
  no org filter; only an insert sets `orgId`, from `context.member`.
- Call core (`core.forOrg(orgId)...`) outside `context.tx`; a failed core call
  must not roll back the plugin's own change.
- Tests: `vite-plus/test`, run with `call(procedure, input, { context: { member } })`.
  `src/test/setup.ts` gives each file its own database, owned by a role without
  BYPASSRLS, so row-level security is real in tests.
