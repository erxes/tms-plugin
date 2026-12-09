import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './i18n/en.json';
import mn from './i18n/mn.json';
import type { Language } from './languages.ts';

/**
 * The site's words in `language`: keys are the English words, as in the staff UI, and mn.json
 * has their Mongolian. Made once per language and page, on the server and in the browser alike.
 */
export const wordsIn = (language: Language) => {
  const i18n = createInstance();

  void i18n.use(initReactI18next).init({
    lng: language,
    fallbackLng: false,
    resources: { mn: { translation: mn }, en: { translation: en } },
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    initAsync: false,
  });

  return i18n;
};
