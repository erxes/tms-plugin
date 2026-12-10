import { createContext } from 'react-router';
import type { Core } from '../server/core.ts';
import type { Session } from '../server/session.ts';
import type { BookingImage, GuestTms, Tms } from '../server/tms.ts';
import type { Vault } from '../server/vault.ts';

/** The company's website as TMS publishes it (`GET /site/website`): nothing here is secret. */
export type Website = Awaited<ReturnType<Tms['website']>>;

export type Social = keyof Website['social'];

/**
 * What the browser may know of a site: the company's website as TMS gives it, where the site
 * answers, and whether this is a member's preview of a draft.
 */
export type PublicSite = Omit<Website, 'status'> & {
  id: string;
  origin: string;
  /** A member's preview of an unpublished draft: the pages say so and are kept by no one. */
  preview: boolean;
};

/** The request's site, set by server/app.ts after the host check. Loaders run on the server only. */
export interface SiteRequest {
  site: PublicSite;
  /** The portal API as this site, for this visitor; it holds the secret key out of sight. */
  tms: Tms;
  /** The portal API as the visitor's guest, with the key to one hold or booking, for checkout. */
  guest: GuestTms;
  bookingImage: BookingImage;
  /** Core's customer sign-in and account routes, as this site, for this visitor. */
  core: Core;
  /** The signed-in traveller, as pages may show them. */
  customer: { id: string; name: string } | null;
  /** Their session with core: its tokens stay on this server, never in loader data. */
  session: Session | null;
  /** Core ended the visitor's session since their last page: they sign in again. */
  sessionEnded: boolean;
  /** The site answers on https, so its cookies are Secure. */
  secure: boolean;
  /** Seals the visitor's checkout and session cookies for this site. */
  vault: Vault;
  /** This response's Content-Security-Policy nonce. */
  nonce: string;
}

export const siteContext = createContext<SiteRequest>();
