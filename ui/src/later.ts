import { type ComponentType, createElement, lazy } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Starts the slot afresh in another language: statuses, dates and amounts are worded outside
 * `t`, so what is on screen would keep the old language's words.
 */
const inLanguage = <P extends object>(component: ComponentType<P>) => {
  const Slot = (props: P) => {
    const { i18n } = useTranslation('tms');

    return createElement(component, { ...props, key: i18n.language });
  };

  return Slot;
};

// Each slot loads when a record or tab first shows it: web loads `./config` for every page.
// The Mongolian text comes with the first of them, so `./config` stays small.
export const later = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy(async () => {
    const [component, text] = await Promise.all([load(), import('~/i18n/i18n.ts')]);

    text.registerTranslations();

    return { default: inLanguage(component) };
  });
