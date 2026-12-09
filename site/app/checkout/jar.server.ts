import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Vault } from '../../server/vault.ts';
import type { SiteRequest } from '../context.ts';

// What a visitor's browser keeps of their booking, in one sealed, httpOnly cookie: the checkout
// under way (its seats held, the keys that make a retry answer the first booking, the names typed
// so far) and the bookings made in this browser with their guest keys. Pages and scripts never see
// a key: only this server opens the cookie (server/vault.ts). Passports, birth dates and emergency
// contacts are never kept in it: they stay in the page until the booking is made.

const JAR_COOKIE = 'tms_checkout';

/**
 * As long as browsers keep a cookie (400 days). TMS decides how long each key opens its booking:
 * until 30 days after the trip.
 */
const KEEP_SECONDS = 60 * 60 * 24 * 400;

/** The bookings a browser remembers: its newest ones. */
const KEEP_BOOKINGS = 5;

/** A random key TMS accepts from a browser's checkout (at least 22 characters). */
export const attemptKey = () => randomBytes(24).toString('base64url');

export const Counts = z.object({
  adults: z.int().min(0).max(60),
  children: z.int().min(0).max(60),
  infants: z.int().min(0).max(60),
});

export type Counts = z.infer<typeof Counts>;

const Short = z.string().max(120);

export const Draft = z.object({
  travellers: z
    .array(z.object({ firstName: Short, lastName: Short, singleRoom: z.boolean() }))
    .max(60),
  contact: z.object({ name: Short, email: Short, phone: Short }),
  /** The booker is one of the travellers: the first. */
  travelling: z.boolean(),
});

export type Draft = z.infer<typeof Draft>;

const HeldSeats = z.object({
  id: z.string(),
  key: z.string(),
  seats: z.int(),
  expiresAt: z.string(),
});

const Checkout = z.object({
  departureId: z.string(),
  counts: Counts,
  hold: HeldSeats.nullable(),
  /** The next hold's idempotency key: a retried hold answers the seats already held. */
  holdAttempt: z.string(),
  /** The booking's idempotency key: a retry, a second press or a refresh answers one booking. */
  bookingAttempt: z.string(),
  draft: Draft.nullable(),
});

export type Checkout = z.infer<typeof Checkout>;

const Kept = z.object({ id: z.string(), key: z.string(), number: z.string() });

export type Kept = z.infer<typeof Kept>;

const Jar = z.object({
  checkout: Checkout.nullable(),
  bookings: z.array(Kept).max(KEEP_BOOKINGS),
});

export type Jar = z.infer<typeof Jar>;

const EMPTY: Jar = { checkout: null, bookings: [] };

/** The visitor's jar, from the `Cookie` header; empty when it is missing, changed or another site's. */
export const jarOf = (request: Request, vault: Vault): Jar => {
  const sealed = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${JAR_COOKIE}=`))
    ?.slice(JAR_COOKIE.length + 1);

  if (!sealed) return EMPTY;

  const read = Jar.safeParse(vault.open(sealed));

  return read.success ? read.data : EMPTY;
};

/** What a browser keeps of one cookie, with room left for its name and attributes. */
const MOST_SEALED = 3800;

/**
 * The jar as it fits one cookie: the names typed go first, then the oldest bookings. The seats
 * held, their keys and the retry keys always stay.
 */
const fitting = (vault: Vault, jar: Jar) => {
  const candidates: Jar[] = [
    jar,
    { ...jar, checkout: jar.checkout && { ...jar.checkout, draft: null } },
    ...jar.bookings.map((_, kept) => ({
      checkout: jar.checkout && { ...jar.checkout, draft: null },
      bookings: jar.bookings.slice(0, jar.bookings.length - 1 - kept),
    })),
  ];

  for (const candidate of candidates) {
    const sealed = vault.seal(candidate);

    if (sealed.length <= MOST_SEALED) return sealed;
  }

  return vault.seal({ checkout: null, bookings: [] });
};

/**
 * The `Set-Cookie` header that keeps `jar`, httpOnly and sealed; Secure when the site answers on
 * https, as its configured origin says, also behind a proxy that ends TLS.
 */
export const keepJar = ({ vault, secure }: Pick<SiteRequest, 'vault' | 'secure'>, jar: Jar) =>
  `${JAR_COOKIE}=${fitting(vault, jar)}; Path=/; Max-Age=${KEEP_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

/** The jar with this booking first, the oldest dropped past five. */
export const withBooking = (jar: Jar, booking: Kept): Jar => ({
  checkout: null,
  bookings: [booking, ...jar.bookings.filter((kept) => kept.id !== booking.id)].slice(
    0,
    KEEP_BOOKINGS,
  ),
});

/** A new checkout on the departure, for these travellers. */
export const freshCheckout = (departureId: string, counts: Counts): Checkout => ({
  departureId,
  counts,
  hold: null,
  holdAttempt: attemptKey(),
  bookingAttempt: attemptKey(),
  draft: null,
});
