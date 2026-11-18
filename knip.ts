import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['{tools,migration,scripts}/*.ts'],
      project: ['*.ts', '{tools,migration,scripts,e2e}/**/*.ts'],
      ignoreDependencies: ['tsrs', 'react-doctor'],
    },
    api: {
      entry: ['scripts/*.ts'],
      project: ['src/**/*.ts', 'scripts/**/*.ts'],
    },
    ui: {
      entry: ['src/config.tsx', 'src/Tms.tsx'],
      project: ['src/**/*.{ts,tsx,css}'],
    },
  },
};

export default config;
