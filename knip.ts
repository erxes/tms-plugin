import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['{tools,migration,scripts}/*.ts'],
      project: ['*.ts', '{tools,migration,scripts,e2e}/**/*.ts'],
      ignoreDependencies: ['tsrs', 'react-doctor'],
    },
    api: {
      // src/main.ts is the bundle's entry (`vp pack`); `pnpm dev:api` starts src/dev.ts.
      entry: ['scripts/*.ts', 'src/main.ts'],
      project: ['src/**/*.ts', 'scripts/**/*.ts'],
    },
    site: {
      // Knip's React Router and Vite plugins find the root, server/dev.ts and app/routes.ts; the
      // route modules it names and the server bundle's entry (vite.config.ts) are listed here.
      entry: ['app/routes/*.{ts,tsx}', 'server/main.ts', 'e2e/*.ts'],
      project: ['{app,server,e2e}/**/*.{ts,tsx,css}'],
    },
    ui: {
      entry: ['src/config.tsx', 'src/Tms.tsx'],
      project: ['src/**/*.{ts,tsx,css}'],
    },
  },
};

export default config;
