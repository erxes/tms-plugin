import { redirect } from 'react-router';
import { siteContext } from '../context.ts';
import { THEME_COOKIE } from '../themeCookie.ts';
import type { Route } from './+types/theme';

const YEAR = 60 * 60 * 24 * 365;

/** A path on this site to go back to; anything else goes home. */
const backTo = (value: FormDataEntryValue | null) =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/';

/** Keeps the visitor's theme in a cookie and returns them to the page they were on. */
export const action = async ({ request, context }: Route.ActionArgs) => {
  const form = await request.formData();
  const theme = form.get('theme');
  // The site's origin says https, also behind a proxy that ends TLS.
  const secure = context.get(siteContext).secure ? '; Secure' : '';

  const cookie =
    theme === 'light' || theme === 'dark'
      ? `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure}`
      : `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;

  return redirect(backTo(form.get('back')), { headers: { 'Set-Cookie': cookie } });
};
