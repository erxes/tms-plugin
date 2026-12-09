import type { PublicSite } from './context.ts';
import { wordsIn } from './i18n.ts';
import { type Language, pathIn } from './languages.ts';

const LOCALES: Record<Language, string> = { mn: 'mn_MN', en: 'en_GB' };

interface Page {
  /** The page's own title, already in its language; the site's name follows it. */
  title?: string;
  /** The page's English name, translated here, when it has no title of its own. */
  heading?: string;
  description?: string;
  image?: string | null;
  type?: 'website' | 'article';
  /** Kept out of search engines: a page with nothing of its own (404, a filtered list). */
  noindex?: boolean;
}

/**
 * A page's title, description and picture for search engines and shared links, its own address,
 * and the same page in the site's other languages.
 */
export const pageMeta = (
  data: { site: PublicSite; language: Language } | undefined,
  pathname: string,
  page: Page = {},
) => {
  if (!data) return [];

  const { site, language } = data;
  const own = page.title ?? (page.heading ? wordsIn(language).t(page.heading) : undefined);
  // The home page has no title of its own: the company's search title, else its name.
  const title = own ? `${own} · ${site.name}` : site.seoTitle[language] || site.name;

  const description =
    page.description ||
    site.seoDescription[language] ||
    site.intro[language] ||
    site.about[language] ||
    undefined;

  const url = `${site.origin}${pathname}`;

  return [
    { title },
    ...(description ? [{ name: 'description', content: description }] : []),
    ...(page.noindex ? [{ name: 'robots', content: 'noindex' }] : []),
    { tagName: 'link', rel: 'canonical', href: url },
    ...site.languages.map((other) => ({
      tagName: 'link',
      rel: 'alternate',
      hrefLang: other,
      href: `${site.origin}${pathIn(pathname, other)}`,
    })),
    {
      tagName: 'link',
      rel: 'alternate',
      hrefLang: 'x-default',
      href: `${site.origin}${pathIn(pathname, site.defaultLanguage)}`,
    },
    { property: 'og:site_name', content: site.name },
    { property: 'og:title', content: own ?? title },
    { property: 'og:type', content: page.type ?? 'website' },
    { property: 'og:url', content: url },
    { property: 'og:locale', content: LOCALES[language] },
    ...(description ? [{ property: 'og:description', content: description }] : []),
    ...(page.image ? [{ property: 'og:image', content: page.image }] : []),
    { name: 'twitter:card', content: page.image ? 'summary_large_image' : 'summary' },
  ];
};
