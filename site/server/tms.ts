import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import type { JsonifiedClient } from '@orpc/openapi-client';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import type { PortalClient } from '@tms/api';
import type { Site } from './config.ts';
import { portalContract } from './contract.ts';

/** The portal API as this server calls it: answers as JSON carries them (dates as strings). */
export type Tms = JsonifiedClient<PortalClient>;

/** Ask core for a new token this long before the one held lapses. */
const RENEW_BEFORE_MS = 60_000;

interface Held {
  token: string;
  until: number;
}

/**
 * Each site's portal token, traded at core for its secret key and kept until a minute before it
 * lapses. One trade runs at a time per site; the token never leaves this server.
 */
export const portalTokens = (now: () => number = Date.now) => {
  const held = new Map<string, Held>();
  const trading = new Map<string, Promise<string>>();

  const trade = async (site: Site) => {
    const core: ContractRouterClient<typeof coreContract> = createORPCClient(
      new OpenAPILink(coreContract, { url: `${site.coreUrl}${CORE_API_PREFIX}` }),
    );

    const { accessToken, expiresIn } = await core.portalAuth.token({
      key: site.secretKey.reveal(),
    });

    held.set(site.id, { token: accessToken, until: now() + expiresIn * 1000 });

    return accessToken;
  };

  return async (site: Site) => {
    const current = held.get(site.id);

    if (current && current.until - RENEW_BEFORE_MS > now()) return current.token;

    const pending = trading.get(site.id) ?? trade(site).finally(() => trading.delete(site.id));

    trading.set(site.id, pending);

    return pending;
  };
};

export type PortalTokens = ReturnType<typeof portalTokens>;

/** How long the catalogue's answers are kept: seats and prices are read again within the minute. */
const KEEP_MS = 20_000;

const KEEP_AT_MOST = 500;

interface Kept {
  until: number;
  status: number;
  type: string;
  body: string;
}

/**
 * The catalogue's answers (GET, 200) per site, kept for 20 seconds: a busy page, or a search
 * engine's crawl, asks TMS once rather than once per visitor. Booking (POST) is never kept.
 */
export const catalogueCache = (now: () => number = Date.now) => {
  const kept = new Map<string, Kept>();

  return (siteId: string) =>
    async (request: Request): Promise<Response> => {
      if (request.method !== 'GET') return fetch(request);

      const key = `${siteId} ${request.url}`;
      const hit = kept.get(key);

      if (hit && hit.until > now()) {
        return new Response(hit.body, {
          status: hit.status,
          headers: { 'content-type': hit.type },
        });
      }

      const answer = await fetch(request);

      if (answer.status !== 200) return answer;

      const body = await answer.text();

      if (kept.size >= KEEP_AT_MOST) kept.delete(kept.keys().next().value ?? '');

      kept.set(key, {
        until: now() + KEEP_MS,
        status: 200,
        type: answer.headers.get('content-type') ?? 'application/json',
        body,
      });

      return new Response(body, {
        status: 200,
        headers: { 'content-type': kept.get(key)?.type ?? '' },
      });
    };
};

export type CatalogueCache = ReturnType<typeof catalogueCache>;

/**
 * The site's portal API for one visitor: its token, and the visitor's address for TMS's limits.
 * With `cache`, the catalogue's answers are kept; without, every answer is TMS's own, now.
 */
export const tmsFor = (
  site: Site,
  tokens: PortalTokens,
  visitor: string,
  cache?: CatalogueCache,
): Tms =>
  createORPCClient(
    new OpenAPILink(portalContract, {
      url: `${site.tmsUrl}/portal/v1`,
      headers: async () => ({ 'x-portal-token': await tokens(site), 'x-visitor-ip': visitor }),
      ...(cache && { fetch: cache(site.id) }),
    }),
  );

/**
 * The portal API as the visitor's guest (`X-Act-As: guest`), for booking and paying: TMS gives the
 * guest's keys and keeps the guest's rules, so this server opens only the hold or booking whose key
 * the visitor's checkout cookie holds. A signed-in visitor's token goes along, so what they book is
 * theirs and `/me` answers them. Never kept: every answer is TMS's own, now.
 */
const guestHeaders = async (
  site: Site,
  tokens: PortalTokens,
  visitor: string,
  signedIn: string | null,
  bookingKey: string | null,
) => ({
  'x-portal-token': await tokens(site),
  'x-visitor-ip': visitor,
  'x-act-as': 'guest',
  ...(bookingKey && { 'x-booking-key': bookingKey }),
  ...(signedIn && { authorization: `Bearer ${signedIn}` }),
});

export const guestFor =
  (site: Site, tokens: PortalTokens, visitor: string, customer: () => string | null) =>
  (bookingKey: string | null): Tms =>
    createORPCClient(
      new OpenAPILink(portalContract, {
        url: `${site.tmsUrl}/portal/v1`,
        headers: () => guestHeaders(site, tokens, visitor, customer(), bookingKey),
      }),
    );

type PhotoRequest =
  | { kind: 'account'; number: string }
  | { kind: 'guest'; id: string; key: string };

/** A resource request uses the same proof as the booking page, without a shared cache. */
export const bookingImageFor =
  (site: Site, tokens: PortalTokens, visitor: string, customer: () => string | null) =>
  async (booking: PhotoRequest, fileId: string, signal: AbortSignal) => {
    const root =
      booking.kind === 'account'
        ? `me/bookings/${encodeURIComponent(booking.number)}`
        : `bookings/${encodeURIComponent(booking.id)}`;

    return fetch(
      `${site.tmsUrl}/portal/v1/${root}/itinerary-images/${encodeURIComponent(fileId)}`,
      {
        headers: await guestHeaders(
          site,
          tokens,
          visitor,
          customer(),
          booking.kind === 'guest' ? booking.key : null,
        ),
        redirect: 'error',
        signal,
      },
    );
  };

export type GuestTms = ReturnType<typeof guestFor>;

export type BookingImage = ReturnType<typeof bookingImageFor>;
