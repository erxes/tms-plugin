# Tours

Tour products, departures, capacity, bookings, passengers, resources, suppliers and costing

An erxes plugin for the new core (Postgres). `api/` is the API: Express 5,
oRPC and Drizzle. `ui/` is the Module Federation remote web loads. `site/` is
the travel companies' public website, a server of its own on the portal API
(`docs/site.md`). Read the `AGENTS.md` in the folder you edit. `docs/architecture.md` has the domain, the
seat rules and what TMS leaves to core and other plugins. `api/src/modules/tours`
is the plainest module: copy its shape for a new one.

<!-- quality:start -->

## Quality

Every erxes repo on the new stack has this section, unchanged. The brackets name the checks that
enforce a rule; `review` marks the part no tool can check. The rewrite keeps every feature and improves the
architecture. Agents write the code and the checks judge it, so a green check lets a change ship
without line-by-line review.

- `vp run check` is the type check: oxfmt, type-aware oxlint on tsrs and knip in about 10 s. Run it after each edit and before each commit; it replaces `tsc`. `vp run fix` formats and autofixes. [vp run check]
- Port what a feature does, not its code. Fix what the old code got wrong instead of carrying it over. [review]
- Use a maintained library when one does the job. Keep dependencies near their latest release and off deprecated APIs. [typescript/no-deprecated, review]
- One way to do each job. Search for the existing helper before writing one, merge the repeats you find, delete what nothing uses. [knip, review]
- Types flow from the database schema to the contract to the UI. Infer them, so each shape is written once. [pnpm check:generated, review]
- API input, output and events are flat rows, as the table stores them: `referenceType` and `referenceId`, never a nested `{ type, id }` object or a `to…Dto` mapper. A value the row lacks comes from the query. [erxes/no-dto-mapper, review]
- Parse outside input with zod and narrow it, so the code needs no `any`, cast or `!`. [typescript/no-explicit-any, typescript/no-unsafe-type-assertion, typescript/no-non-null-assertion]
- Lint and type rules are the spec: when one fires, fix the code. Silencing it is never the fix, whether by a disable comment, `@ts-ignore`, an override, an ignore, a weaker option or a raised limit. A rule that is wrong changes in its own PR. [typescript/ban-ts-comment, review]
- Split a file or function that outgrows its limit by responsibility (router, service, queries). [max-lines, max-lines-per-function, review]
- Finish the work in the change, with no TODO or FIXME left in code. [no-warning-comments]
- Tests call the public interface (HTTP, the typed client, the rendered page) and assert what it does, never source strings or code shapes. [review]
- Every test runs: a skipped test or an empty suite fails the run. A failing test gets its code or its wrong expectation fixed, never loosened or deleted. [vp run test, review]
- Log through the structured logger, with the facts as fields. A caught error is rethrown or logged with its context. [no-console, review]
- Make the long-term change in one go, with no backward-compatibility shim, stopgap or speculative option. [review]
- Docs, PRs and copy are short: plain words, active voice, what it does or the number. [review]

<!-- quality:end -->

## This repo

- `vp run check` runs the escape guard, format, lint, types, knip, the docs guard
  React Doctor on `ui/`, `pnpm check:i18n` and `pnpm check:generated`. The translation check
  fails when a `t('…')` key has no Mongolian, a Mongolian entry is no longer in the code, their
  `{{values}}` differ, or an English plural belongs to no key. The drift check compares migrations with the schema
  and `api/openapi.json` and `api/openapi.v1.json` (the portal API) with the routers' request and
  response schemas. After a deliberate contract change, run `pnpm openapi` and
  commit both documents.
- Other gates: `vp run test` on real Postgres via `DATA_TEST_URL`,
  `pnpm check:rls`, `pnpm build`. `vp run fix` formats and fixes lint.
- Run browser tests on an isolated Core and TMS stack. CI uses
  `deploy/docker-compose.yml` and `deploy/e2e.sh`. See `docs/site.md` for website test configuration.
- Core finds the plugin by these names, so they stay fixed: plugin `tms`,
  remote `tms_ui` exposing `./config` and `./tms`, pages under `/tms/*`.
- Every table, index and constraint starts with `tms_`, and every table has
  `org_id` with forced row-level security, or is listed in `tools/no-org-id.sql`
  with the reason. Core and other plugins share the database. [pnpm check:rls]
- The lint rules are `@erxes/lint`'s preset (`vite.config.ts`). It,
  `tools/test/no-skips.ts` and `tools/check-rls.sql` come from core unchanged, as
  does the quality section above. Change them in core.
- The plugin reaches core only through `@erxes/plugin-sdk` (`api/src/core.ts`)
  and the UI's `pluginFetch`. It never reads `core_*` tables or imports core code.
- Members are signed in by core: the UI sends a session token, the API checks it
  with `verifyPluginSession`. The same procedures are REST at `/api/member/v1`
  for scripts, which get the token from core with an API key;
  `/api/openapi/member.json` documents them (the manifest's `api.docs`) and core's
  Settings › Developer › API reference shows it. Sales channels call `/portal/v1`
  (`api/src/public`) from their web and mobile apps (publishable key) and their server
  (secret key) with `X-Portal-Token`, a core token for the portal's key
  (Settings › API keys › Portal keys); the portal names the organisation and channel.
  `verifyPortalRequest` checks the token, the traveller, the browser's address and whom
  to rate-limit (`public/http.ts`); the signed-in traveller's own routes are
  `/portal/v1/me/*` and need their customer token too. `/public/v1` and `/customer` are
  the old addresses, kept while sites move. TMS issues no keys.
- Skills in `.agents/skills/`: `endpoint` for a procedure, `schema-change` for a
  table or column, `verify` before calling a change done.
- What core promises plugins, and what counts as a breaking change, is core's
  `plugin-contract` skill (erxes repo, branch `postgre`).

- Data Extensions: `objects.ts` declares the six record types. Their views expose
  `custom_fields` from `tms_properties` by field id; saves use `dataValues.check`
  with the member and empty `appliesTo` (these types have no group limits).
  UI record types register `dataFields`.
