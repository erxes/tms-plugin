import { siteContext } from '../context.ts';
import { sharedFor } from '../caching.ts';
import { brandCss } from '../theme.ts';
import type { Route } from './+types/brand';

/** The site's colours as a stylesheet of its own, so pages carry no inline styles. */
export const loader = ({ context }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site } = visit;

  return new Response(brandCss(site), {
    headers: { 'Content-Type': 'text/css; charset=utf-8', ...sharedFor(visit, 300) },
  });
};
