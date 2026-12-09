import { redirect } from 'react-router';
import { siteContext } from '../context.ts';
import { preferred } from '../languages.ts';
import type { Route } from './+types/waitlistLink';

/**
 * Core links a waitlist offer's message to `/me/waitlist/{id}` on the portal's first address: the
 * account's offer page, in the visitor's language. Signing in comes first there.
 */
export const loader = ({ request, context, params }: Route.LoaderArgs) => {
  const { site } = context.get(siteContext);

  const language = preferred(
    request.headers.get('accept-language'),
    site.languages,
    site.defaultLanguage,
  );

  return redirect(`/${language}/account/waitlist/${encodeURIComponent(params.id)}`, {
    headers: { Vary: 'Accept-Language', 'Cache-Control': 'private, no-store' },
  });
};
