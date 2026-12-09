/** The languages a site can offer; tours are written in these too (TMS `CONTENT_LANGUAGES`). */
export const LANGUAGES = ['mn', 'en'] as const;

export type Language = (typeof LANGUAGES)[number];

const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some((language) => language === value);

/** Each language's own name, as the switcher shows it. */
export const LANGUAGE_NAMES: Record<Language, string> = { mn: 'Монгол', en: 'English' };

/** The visitor's first language the site offers, by `Accept-Language`, else the site's own. */
export const preferred = (header: string | null, offered: Language[], fallback: Language) => {
  const asked = (header ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', ...rest] = part.trim().split(';');
      const weight = rest.find((piece) => piece.trim().startsWith('q='));

      return {
        tag: tag.trim().toLowerCase().split('-')[0],
        q: weight ? Number(weight.trim().slice(2)) : 1,
      };
    })
    .filter(({ q }) => Number.isFinite(q) && q > 0)
    .toSorted((a, b) => b.q - a.q);

  return (
    asked
      .map(({ tag }) => tag)
      .find((tag): tag is Language => isLanguage(tag) && offered.includes(tag)) ?? fallback
  );
};

/** The language an address starts with, when its first part is one. */
export const languageAt = (pathname: string) => {
  const first = pathname.split('/')[1];

  return isLanguage(first) ? first : undefined;
};

/** The same page in `language`: the address with its first part swapped. */
export const pathIn = (pathname: string, language: Language) =>
  pathname.replace(/^\/[^/]+/, `/${language}`);

/** The page's language: the address's, when the site offers it, else the site's own. */
export const languageOf = (
  site: { languages: Language[]; defaultLanguage: Language },
  asked: string | undefined,
): Language => (isLanguage(asked) && site.languages.includes(asked) ? asked : site.defaultLanguage);

/** The page's language, as the root's i18n instance was made for it. */
export const languageFrom = (language: string): Language =>
  isLanguage(language) ? language : 'en';
