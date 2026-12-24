import { Outlet, redirect, useRouteLoaderData } from 'react-router';
import { attempt } from '../catalogue.server.ts';
import { revalidates } from '../checkout/unanswered.ts';
import { siteContext } from '../context.ts';
import { languageOf, pathIn } from '../languages.ts';
import { Chrome, PageFailed } from '../layout/Frame.tsx';
import type { loader as rootLoader } from '../root.tsx';
import type { Route } from './+types/layout';

/**
 * The address's language. Another first part (a language the site doesn't offer, or none at all)
 * goes to the same page in the site's own language.
 */
export const loader = async ({ context, request, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site, customer } = visit;
  const language = languageOf(site, params.lang);

  if (params.lang !== language) {
    const { pathname, search } = new URL(request.url);
    // A navigation in the browser asks for the page's data at its address plus `.data`.
    const page = pathname.replace(/\.data$/, '');

    return redirect(`${pathIn(page, language)}${search}`);
  }

  // The catalogue's facets, kept for 20 seconds as the home and tours pages ask for them. Unknown
  // (TMS did not answer) keeps Destinations in the menu: its page says what went wrong.
  const facets = await attempt(visit, 'the facets', () => visit.tms.tours.facets({ language }));

  return {
    site,
    language,
    places: facets === null || facets.destinations.length > 0,
    year: new Date().getUTCFullYear(),
    // Only the first name: the header greets them; nothing else of the session reaches the page.
    traveller: customer ? { name: customer.name } : null,
  };
};

/** Not after a checkout step that got no answer: see `revalidates`. */
export const shouldRevalidate = revalidates;

export default function SiteLayout({ loaderData, matches: [root] }: Route.ComponentProps) {
  return (
    <Chrome frame={{ ...loaderData, theme: root.loaderData.theme }}>
      <Outlet />
    </Chrome>
  );
}

/**
 * A page under the layout that failed on the server (TMS or core down, say): inside the site's own
 * header, footer and menus, with the traveller still signed in.
 */
export const ErrorBoundary = ({ error }: Route.ErrorBoundaryProps) => {
  const frame = useRouteLoaderData<typeof loader>('routes/layout');
  const root = useRouteLoaderData<typeof rootLoader>('root');

  return <PageFailed error={error} frame={frame && { ...frame, theme: root?.theme ?? null }} />;
};
