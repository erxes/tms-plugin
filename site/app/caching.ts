import type { SiteRequest } from './context.ts';

/**
 * The `Cache-Control` of an answer every visitor of the site shares, kept `seconds`. A member's
 * preview and a signed-in visitor's answers are already `private, no-store` (the server's steps),
 * and stay so: no shared cache serves a draft or a traveller's page to anyone else.
 */
export const sharedFor = (
  { site, session }: Pick<SiteRequest, 'site' | 'session'>,
  seconds: number,
): Record<string, string> =>
  site.preview || session ? {} : { 'Cache-Control': `public, max-age=${seconds}` };
