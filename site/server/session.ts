import { ORPCError } from '@orpc/client';
import { z } from 'zod';
import { logger } from './logger.ts';
import type { Vault } from './vault.ts';

// A signed-in traveller's session with core, kept for them by this server: core's tokens in one
// sealed, httpOnly cookie per site, which pages and scripts never read. Each request refreshes it
// shortly before core's access token lapses; core rotates the refresh token each time.

const SESSION_COOKIE = 'tms_session';

/** Core's refresh token lasts 90 days from its last use; the cookie lasts as long. */
const KEEP_SECONDS = 60 * 60 * 24 * 90;

/** Refresh this long before the access token lapses, so no call carries a lapsed one. */
const REFRESH_BEFORE_MS = 60_000;

/** How long a refresh's answer is kept for requests that still carry the old cookie. */
const ANSWER_KEPT_MS = 60_000;

const Session = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  /** When the access token lapses (ms since the epoch). */
  expiresAt: z.number(),
  customerId: z.string(),
  /** The traveller's first name, for the page's header. */
  name: z.string(),
});

export type Session = z.infer<typeof Session>;

/** Core's tokens, as sign-in, sign-up and refresh answer them. */
export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export const sessionOf = (cookie: string | undefined, vault: Vault): Session | null => {
  const sealed = (cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);

  if (!sealed) return null;

  const read = Session.safeParse(vault.open(sealed));

  return read.success ? read.data : null;
};

/** The session for tokens core just gave, for the traveller it names. */
export const sessionFrom = (
  tokens: Tokens,
  customer: { customerId: string; name: string },
  now = Date.now(),
): Session => ({
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken,
  expiresAt: now + tokens.expiresIn * 1000,
  ...customer,
});

/** The `Set-Cookie` header keeping `session`, or ending it when null; Secure on an https site. */
export const sessionCookie = (secure: boolean, vault: Vault, session: Session | null) =>
  session
    ? `${SESSION_COOKIE}=${vault.seal(session)}; Path=/; Max-Age=${KEEP_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
    : `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

/** The session after a request: the same, renewed, or ended (null) when core refused it. */
export interface Kept {
  session: Session | null;
  changed: boolean;
}

const refused = (error: unknown) =>
  error instanceof ORPCError && (error.status === 401 || error.code === 'INVALID_TOKEN');

/**
 * Keeps sessions fresh. One refresh runs per refresh token, and its answer is kept a minute: core
 * ends a session whose used refresh token comes again, which two requests at once would do.
 */
export const sessionKeeper = (now: () => number = Date.now) => {
  const refreshing = new Map<string, { at: number; answer: Promise<Session | null> }>();

  const renew = async (session: Session, refresh: (token: string) => Promise<Tokens>) => {
    try {
      const { customerId, name } = session;

      return sessionFrom(await refresh(session.refreshToken), { customerId, name }, now());
    } catch (error) {
      if (refused(error)) return null;

      throw error;
    }
  };

  return async (session: Session, refresh: (token: string) => Promise<Tokens>): Promise<Kept> => {
    if (session.expiresAt - REFRESH_BEFORE_MS > now()) return { session, changed: false };

    for (const [token, kept] of refreshing) {
      if (now() - kept.at > ANSWER_KEPT_MS) refreshing.delete(token);
    }

    const running = refreshing.get(session.refreshToken) ?? {
      at: now(),
      answer: renew(session, refresh),
    };

    refreshing.set(session.refreshToken, running);

    try {
      return { session: await running.answer, changed: true };
    } catch (error) {
      // Core didn't answer: keep the session; the next request tries again.
      refreshing.delete(session.refreshToken);
      logger.warn({ err: error }, 'core did not renew a session');

      return { session, changed: false };
    }
  };
};

export type SessionKeeper = ReturnType<typeof sessionKeeper>;
