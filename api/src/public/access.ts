import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import type { Caller } from './caller.ts';
import {
  carryToBooking,
  issueKey,
  opensBooking,
  opensHold,
  revokeKeys,
} from '#/modules/bookings/guestKeys.ts';

// Who may reach an existing booking or hold through the portal API
// (docs/browser-booking-access.md):
// - the company's server (a secret key's token): every one on its channel, as before;
// - anyone else (a publishable key, or core's agent) only with proof that it is theirs: signed in
//   as its owner, or holding its guest key. An id, a number or an email is no proof.

/** What the portal route asks of a caller, beyond its channel's scopes. */
export interface Asking {
  caller: Caller;
  customer: CustomerSignIn | null;
  guestKey: string | null;
}

export type BookingAction = 'read' | 'pay' | 'confirm' | 'update' | 'cancel';

/**
 * What a booking's owner or guest may do through the portal API. Changing details or cancelling
 * is the company's: travellers ask it (docs/browser-booking-access.md).
 */
const TRAVELLER_MAY: ReadonlySet<BookingAction> = new Set(['read', 'pay', 'confirm']);

const noBooking = () => new ORPCError('NOT_FOUND', { message: 'No such booking' });

/**
 * The booking, when the caller may do `action` to it; 404 when it isn't on the caller's channel or
 * the caller has no proof it is theirs, 403 when it is theirs but the action is the company's.
 */
export const reachBooking = async (
  tx: Tx,
  { caller, customer, guestKey }: Asking,
  id: string,
  action: BookingAction,
) => {
  const [booking] = await tx
    .select({
      channelId: bookings.channelId,
      status: bookings.status,
      ownerCustomerId: bookings.ownerCustomerId,
    })
    .from(bookings)
    .where(eq(bookings.id, id));

  if (!booking || booking.channelId !== caller.channelId) throw noBooking();

  if (caller.server) return booking;

  const owner = Boolean(customer) && booking.ownerCustomerId === customer?.customerId;

  if (!owner && !(await opensBooking(tx, guestKey, id))) throw noBooking();

  if (!TRAVELLER_MAY.has(action)) {
    throw new ORPCError('FORBIDDEN', {
      message: 'Only the company can change or cancel this booking: ask it',
    });
  }

  return booking;
};

const noHold = () => new ORPCError('NOT_FOUND', { message: 'No such hold' });

/** Whether the hold is the open offer of the signed-in traveller's own waitlist entry here. */
const offeredTo = async (tx: Tx, customerId: string, channelId: string, holdId: string) => {
  const [entry] = await tx
    .select({ id: waitlist.id })
    .from(waitlist)
    .where(
      and(
        eq(waitlist.holdId, holdId),
        eq(waitlist.customerId, customerId),
        eq(waitlist.channelId, channelId),
        eq(waitlist.status, 'offered'),
      ),
    );

  return Boolean(entry);
};

/**
 * The hold's channel and status, when the caller may use it: the company's server, the guest
 * holding its key, the signed-in traveller it was offered to from their waitlist entry, or the
 * signed-in owner of the booking it became (a retried confirm).
 */
export const reachHold = async (tx: Tx, { caller, customer, guestKey }: Asking, id: string) => {
  const [hold] = await tx
    .select({ channelId: holds.channelId, status: holds.status })
    .from(holds)
    .where(eq(holds.id, id));

  if (!hold || hold.channelId !== caller.channelId) throw noHold();

  if (caller.server || (await opensHold(tx, guestKey, id))) return hold;

  if (!customer) throw noHold();

  const [owned] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.holdId, id), eq(bookings.ownerCustomerId, customer.customerId)));

  if (owned || (await offeredTo(tx, customer.customerId, caller.channelId, id))) return hold;

  throw noHold();
};

/**
 * The booking becomes the signed-in traveller's online, unless it already is someone's: true when
 * this call made it theirs.
 */
export const ownBy = async (tx: Tx, bookingId: string, customerId: string) =>
  (
    await tx
      .update(bookings)
      .set({ ownerCustomerId: customerId })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.ownerCustomerId)))
      .returning({ id: bookings.id })
  ).length > 0;

/** A browser's idempotency key opens a retried create, so it must be a hard-to-guess secret. */
const STRONG_KEY = 22;

export const assertStrongKey = (caller: Caller, idempotencyKey: string | undefined) => {
  if (!caller.server && idempotencyKey !== undefined && idempotencyKey.length < STRONG_KEY) {
    throw new ORPCError('BAD_REQUEST', {
      message: `From a browser or app, an idempotencyKey has at least ${STRONG_KEY} random characters`,
    });
  }
};

/**
 * Who holds a booking just made, answered with the guest's key when there is one. A signed-in
 * traveller (their token, from a browser or the company's server) owns it, and the hold's key
 * stops. A browser's guest keeps the hold's key, now for the booking too, or gets a new one. A
 * retry answers the same; a server's booking, or one someone owns, gets no key.
 */
export const handOver = async (
  tx: Tx,
  { caller, customer }: Asking,
  booking: { id: string; ownerCustomerId: string | null },
  holdId: string | null,
) => {
  if (
    booking.ownerCustomerId &&
    !caller.server &&
    booking.ownerCustomerId !== customer?.customerId
  ) {
    throw noBooking();
  }

  if (customer) {
    await ownBy(tx, booking.id, customer.customerId);

    if (holdId) await revokeKeys(tx, { holdId }, 'owned');

    return null;
  }

  if (caller.server || booking.ownerCustomerId) return null;

  if (holdId) await carryToBooking(tx, holdId, booking.id);

  return issueKey(tx, caller.orgId, caller.channelId, { bookingId: booking.id });
};
