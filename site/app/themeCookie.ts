import type { Theme } from './layout/Switches.tsx';

/** The cookie that keeps the visitor's theme; none means their device's own setting. */
export const THEME_COOKIE = 'theme';

/** The theme the `Cookie` header asks for: light, dark, or null for the device's own. */
export const themeIn = (cookie: string | null): Theme => {
  const asked = (cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${THEME_COOKIE}=`))
    ?.slice(THEME_COOKIE.length + 1);

  return asked === 'light' || asked === 'dark' ? asked : null;
};
