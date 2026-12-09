import { resolve } from 'node:path';
import { preset } from '@erxes/lint';
import { configDefaults, defineConfig } from 'vite-plus';
import { noSkips } from './tools/test/no-skips.ts';

// The type check is tsrs (TypeScript 7) running as oxlint's tsgolint.
const tsrs = 'OXLINT_TSGOLINT_PATH=node_modules/.bin/tsrs-lint';

// Vite Task tracks the files each command reads; the lockfile is listed too, so an
// install that changes a dependency always reruns the task.
const tracked = { input: [{ auto: true }, 'pnpm-lock.yaml'] };

/** The ui/ rules that point at erxes-ui, which site/ doesn't use (it renders outside erxes). */
const ERXES_UI_ONLY = new Set([
  'no-restricted-imports',
  'no-restricted-globals',
  'no-restricted-properties',
  'erxes/no-erxes-ui-copy',
  'shadcn/no-restyle',
]);

const reactDoctor = 'react-doctor --no-score --no-supply-chain --blocking warning';

export default defineConfig({
  run: {
    tasks: {
      // A rerun with no edits replays the last result.
      check: {
        command: `erxes-check-escapes && pnpm --filter @tms/site typegen && ${tsrs} vp check && ${reactDoctor} && knip && erxes-check-docs && pnpm check:i18n && pnpm check:generated`,
        cache: tracked,
      },
      fix: { command: `pnpm --filter @tms/site typegen && ${tsrs} vp check --fix`, cache: false },
      test: { command: 'vp test run', cache: { ...tracked, env: ['DATA_TEST_URL'] } },
    },
  },
  fmt: {
    singleQuote: true,
    sortPackageJson: true,
    ignorePatterns: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      'api/drizzle/**',
      'api/openapi.json',
      'api/openapi.v1.json',
      'api/portal.contract.json',
      'pnpm-lock.yaml',
      'e2e/test-results/**',
      'site/build/**',
      'site/.react-router/**',
    ],
  },
  // The rules core and every plugin share, with the overrides for a plugin's api/, ui/ and
  // migration kit. Change them in core's packages/lint; a new @erxes/lint brings them here.
  lint: {
    ...preset,
    ignorePatterns: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      'e2e/test-results/**',
      'site/build/**',
      'site/.react-router/**',
    ],
    overrides: [
      ...preset.overrides,
      // The website is React too: it gets the preset's React, accessibility and class rules for
      // ui/, without those that send ui/ to erxes-ui's own components, storage and formatting,
      // which a public site doesn't load.
      ...preset.overrides
        .filter((override) => override.files.includes('ui/**'))
        .map(({ rules, ...override }) => ({
          ...override,
          files: ['site/**'],
          rules: Object.fromEntries(
            Object.entries(rules).filter(([name]) => !ERXES_UI_ONLY.has(name)),
          ),
        })),
      {
        // React Router and Playwright load these through their default export: the configs, the
        // route modules, the server entry and the E2E global setup (site/AGENTS.md).
        files: [
          'site/vite.config.ts',
          'site/react-router.config.ts',
          'site/app/routes.ts',
          'site/app/root.tsx',
          'site/app/entry.server.tsx',
          'site/app/routes/*.tsx',
          'site/e2e/playwright.config.ts',
          'site/e2e/stack.ts',
        ],
        rules: { 'import/no-default-export': 'off' },
      },
      {
        // The one place the website reads its environment, as api/src/config.ts is the API's.
        files: ['site/server/config.ts', 'site/e2e/playwright.config.ts', 'site/e2e/stack.ts'],
        rules: { 'node/no-process-env': 'off' },
      },
      {
        // Playwright loads its config through the default export, and the config reads
        // where the stack runs, as the preset lets vite.config.ts (core's e2e does the same).
        files: ['e2e/playwright.config.ts'],
        rules: { 'import/no-default-export': 'off', 'node/no-process-env': 'off' },
      },
    ],
  },
  test: {
    reporters: [...configDefaults.reporters, noSkips()],
    // A pull request runs only the test files its changes reach through imports (`--changed`,
    // plugin CI's integration job). A change to an input tests read without importing it reruns
    // every file: the toolchain and CI, the test setup, and the files code reads at run time
    // (migrations, SQL, JSON), which is anything in api/, ui/ that isn't TypeScript.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      '**/.github/**',
      '**/pnpm-lock.yaml',
      '**/pnpm-workspace.yaml',
      '**/.node-version',
      '**/patches/**',
      '**/tsconfig*.json',
      '**/tools/test/**',
      '**/api/src/test/**',
      '**/{api,ui}/**/!(*.ts|*.tsx)',
    ],
    projects: [
      {
        root: 'api',
        test: {
          name: 'api',
          include: ['src/**/*.test.ts'],
          environment: 'node',
          setupFiles: [resolve(import.meta.dirname, 'api/src/test/setup.ts')],
          // config.ts needs these; tests never reach core.
          env: {
            CORE_URL: 'http://127.0.0.1:9',
            PLUGIN_SECRET: 'test-secret-'.padEnd(32, 'x'),
            LOG_LEVEL: 'silent',
          },
        },
      },
      {
        root: 'site',
        test: {
          name: 'site',
          include: ['{app,server}/**/*.test.ts'],
          environment: 'node',
          env: { LOG_LEVEL: 'silent' },
        },
      },
    ],
  },
});
