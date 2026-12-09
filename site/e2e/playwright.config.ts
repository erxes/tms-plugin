import { defineConfig, devices } from '@playwright/test';

// The built website on the isolated stack (docs/site.md): stack.ts seeds two companies and starts
// the server; each spec runs in the light and the dark theme.
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results/runs',
  globalSetup: './stack.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  reporter: 'list',
  timeout: 60_000,
  // DOM snapshots off: their recorder's script is blocked, and logged, in a sandboxed frame.
  use: { trace: { mode: 'retain-on-failure', snapshots: false }, screenshot: 'only-on-failure' },
  projects: [
    ...(['light', 'dark'] as const).map((colorScheme) => ({
      name: colorScheme,
      testIgnore: 'branding.spec.ts',
      use: { ...devices['Desktop Chrome'], colorScheme },
    })),
    // It changes what Gobi's visitors see, so it runs once the other specs are done.
    {
      name: 'branding',
      dependencies: ['light', 'dark'],
      testMatch: 'branding.spec.ts',
      use: devices['Desktop Chrome'],
    },
  ],
});
