import { sharedFor } from '../caching.ts';
import { siteContext } from '../context.ts';
import type { Route } from './+types/robots';

/** Every page may be indexed; the sitemap lists them. Filtered lists say noindex themselves. */
export const loader = ({ context }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site } = visit;

  return new Response(
    `User-agent: *\nAllow: /\nDisallow: /theme\n\nSitemap: ${site.origin}/sitemap.xml\n`,
    {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        ...sharedFor(visit, 3600),
      },
    },
  );
};
