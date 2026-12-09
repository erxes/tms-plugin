import { redirect } from 'react-router';
import { siteContext } from '../context.ts';
import { preferred } from '../languages.ts';
import type { Route } from './+types/language';

export const loader = ({ request, context }: Route.LoaderArgs) => {
  const { site } = context.get(siteContext);

  return redirect(
    `/${preferred(request.headers.get('accept-language'), site.languages, site.defaultLanguage)}`,
    { headers: { Vary: 'Accept-Language' } },
  );
};
