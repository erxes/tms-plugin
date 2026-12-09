import { attempt } from '../catalogue.server.ts';
import { sharedFor } from '../caching.ts';
import { siteContext } from '../context.ts';
import { hasContact } from '../layout/nav.ts';
import type { Route } from './+types/sitemap';

const PAGES = 20;

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/**
 * Every public page in each of the site's languages, each with its other languages: the pages, and
 * every tour on sale. Only what the channel sells is listed.
 */
export const loader = async ({ context }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site } = visit;
  const ids: string[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < PAGES; page += 1) {
    const listed = await attempt(visit, 'the sitemap', () =>
      visit.tms.tours.list({ limit: 100, ...(cursor ? { cursor } : {}) }),
    );

    if (!listed) break;

    ids.push(...listed.items.map((tour) => tour.id));
    cursor = listed.nextCursor ?? undefined;

    if (!cursor) break;
  }

  const paths = [
    '',
    '/tours',
    '/destinations',
    ...(hasContact(site) ? ['/contact'] : []),
    ...ids.map((id) => `/tours/${id}`),
  ];

  const entries = paths.flatMap((path) =>
    site.languages.map(
      (language) =>
        `<url><loc>${escape(`${site.origin}/${language}${path}`)}</loc>${site.languages
          .map(
            (other) =>
              `<xhtml:link rel="alternate" hreflang="${other}" href="${escape(`${site.origin}/${other}${path}`)}"/>`,
          )
          .join('')}</url>`,
    ),
  );

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.join('')}</urlset>\n`,
    {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        ...sharedFor(visit, 600),
      },
    },
  );
};
