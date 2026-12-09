import { redirect } from 'react-router';
import { signOut } from '../account/auth.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import type { Route } from './+types/signOut';

/** Signs the traveller out here and at core; a page asking for it is sent home. */
export const action = async ({ context, params }: Route.ActionArgs) => {
  const visit = context.get(siteContext);

  return signOut(visit, languageOf(visit.site, params.lang));
};

export const loader = ({ params }: Route.LoaderArgs) => redirect(`/${params.lang}`);
