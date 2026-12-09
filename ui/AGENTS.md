# ui

The Module Federation remote `tms_ui`. web loads `./config` (`CONFIG`)
and renders `./tms` (the `Tms` export) under `/tms/*`.

- `rsbuild.config.ts` declares web's shared singletons with `import: false`,
  reading the list from `erxes-ui/federation`, so it follows the installed
  erxes-ui. A missing name bundles a second copy and breaks at runtime.
- Build pages from `erxes-ui` components and its public package exports. The host
  provides React, the router, the query client and erxes-ui; web's CSS
  styles them, so use Tailwind classes web already uses.
- A feature lives in `src/modules/<feature>` and is imported as `@/<feature>/...`;
  shared code is `~/...` (`src/components`, `src/lib`). The six lists share
  `src/components/ListPage.tsx` for filter, sort, display and empty state.
- Data goes through `src/orpc.ts`: `useQuery(orpc.tours.list.queryOptions(...))`,
  `useMutation(orpc.tours.create.mutationOptions(...))`. Types come from
  `api/src/router.ts`; after a mutation, invalidate `orpc.<group>.key()`.
- Text uses `t(key, 'English default')` from `react-i18next`, with the Mongolian in
  `src/i18n/mn.json`; `pnpm check:i18n` fails on a key without one.
- Development: `pnpm dev:ui` serves `http://localhost:3099/remoteEntry.js`;
  web loads it from the manifest's `UI_ENTRY_URL` or from its own
  `PUBLIC_PLUGINS=tms_ui@http://localhost:3099/remoteEntry.js`.
