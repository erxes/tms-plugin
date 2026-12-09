import type { PublicSite } from '../context.ts';
import type { Language } from '../languages.ts';

/**
 * The site's pages in its menus: Destinations only when its tours go somewhere (`places`), Contact
 * only when the company gave a way to reach it.
 */
export const navOf = (site: PublicSite, language: Language, places: boolean) => [
  { to: `/${language}`, label: 'Home', end: true },
  { to: `/${language}/tours`, label: 'Tours', end: false },
  ...(places ? [{ to: `/${language}/destinations`, label: 'Destinations', end: false }] : []),
  ...(hasContact(site) ? [{ to: `/${language}/contact`, label: 'Contact', end: false }] : []),
];

export const hasContact = (site: PublicSite) =>
  Boolean(site.email || site.phone || Object.values(site.address).some(Boolean));
