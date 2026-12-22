/** The languages a tour's content is written in; one is its own, the other a translation. */
export const CONTENT_LANGUAGES = ['mn', 'en'] as const;
export const LANGUAGE_NAMES = { mn: 'Mongolian', en: 'English' } as const;

export type Language = keyof typeof LANGUAGE_NAMES;

/** The other language a tour can be read in: the one translated into. */
export const otherLanguage = (language: Language): Language => (language === 'mn' ? 'en' : 'mn');
