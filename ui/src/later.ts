import { type ComponentType, lazy } from 'react';

// Each slot loads when a record or tab first shows it: web loads `./config` for every page.
// The Mongolian text comes with the first of them, so `./config` stays small.
export const later = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy(async () => {
    const [component, text] = await Promise.all([load(), import('~/i18n/i18n.ts')]);

    text.registerTranslations();

    return { default: component };
  });
