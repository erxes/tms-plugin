import { defineConfig, devices } from '@playwright/test';
import { OWNER_STATE, type StackOptions } from './fixtures.ts';

// The stack under test: deploy/docker-compose.yml, as CI starts it.
const { CI, E2E_BASE_URL, E2E_PLUGIN_URL } = process.env;

const pluginURL = E2E_PLUGIN_URL ?? 'http://localhost:3399';

const member = {
  ...devices['Desktop Chrome'],
  storageState: OWNER_STATE,
  // The manifest gives browsers the plugin as http://tms:<port>, its name on the
  // stack's network; the stack publishes that port on this host.
  launchOptions: { args: ['--host-resolver-rules=MAP tms 127.0.0.1'] },
};

/**
 * Daily flows in Chromium against core's web with this plugin installed, on a fresh
 * database. The setup project creates the organisation through core's API; every spec
 * reuses its owner session. Each flow runs in the light and the dark theme, so axe
 * checks contrast in both.
 */
export default defineConfig<StackOptions>({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(CI),
  // One per core of CI's 2-core runners, which run the stack too: four starved the browser.
  workers: 2,
  reporter: CI ? [['github'], ['list']] : 'list',
  // A worker's first page loads web and every plugin's remote before it shows anything.
  expect: { timeout: 15_000 },
  // Four flows at once share one stack: a flow takes up to half a minute when they overlap.
  timeout: 60_000,
  use: {
    baseURL: E2E_BASE_URL ?? 'http://localhost:8080',
    // The plugin as this host reaches it (the stack publishes TMS_PORT).
    pluginURL,
    // A failure keeps the trace's actions, network and screenshots. DOM snapshots stay off: their
    // recorder runs a script in every frame, and a frame sandboxed without scripts (core's receipt
    // preview) logs the block as a console error that no spec could tell from a real one.
    trace: { mode: 'retain-on-failure', snapshots: false },
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: 'owner.setup.ts' },
    ...(['light', 'dark'] as const).map((colorScheme) => ({
      name: colorScheme,
      dependencies: ['setup'],
      testIgnore: 'settings.spec.ts',
      use: { ...member, colorScheme },
    })),
    // The organisation has one settings row: its spec takes both themes in turn on its own.
    { name: 'settings', dependencies: ['setup'], testMatch: 'settings.spec.ts', use: member },
  ],
});
