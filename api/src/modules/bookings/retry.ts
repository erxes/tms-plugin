import { createHmac } from 'node:crypto';
import { eq, or, sql } from 'drizzle-orm';
import { config } from '#/config.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { conflict } from '../shared.ts';
import type { AgreedPrice, CreateInput } from './create.ts';
import { bookingColumns } from './model.ts';

export interface BookingRequest {
  input: CreateInput;
  fingerprint: string;
}

/** Keep the original request comparable after staff edits, without storing a copy of traveller data. */
export const bookingRequest = (
  input: CreateInput,
  origin = 'member',
  extra?: AgreedPrice | { values: Record<string, unknown> },
): BookingRequest => {
  const { idempotencyKey: _key, ...terms } = input;

  const snapshot = JSON.stringify([origin, terms, extra], (_field, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : Number(a > b))),
        )
      : value,
  );

  return {
    input,
    fingerprint: createHmac('sha256', config.pluginSecret).update(snapshot).digest('hex'),
  };
};

/** The supplied key and hold must name the same booking and have the original terms. */
export const bookingForRetry = async (
  tx: Tx,
  { input, fingerprint }: BookingRequest,
  lock = false,
) => {
  const { idempotencyKey, holdId, channelId, departureId } = input;

  if (!idempotencyKey && !holdId) return undefined;

  const rows = tx
    .select({
      ...bookingColumns,
      fingerprint: bookings.requestFingerprint,
      originalKey: bookings.idempotencyKey,
    })
    .from(bookings)
    .where(
      or(
        idempotencyKey ? eq(bookings.idempotencyKey, idempotencyKey) : undefined,
        holdId ? eq(bookings.holdId, holdId) : undefined,
      ),
    )
    .orderBy(bookings.id);

  const [matched, other] = await (lock ? rows.for('update') : rows);

  if (!matched) return undefined;

  const { fingerprint: stored, originalKey, ...booking } = matched;

  if (
    other ||
    stored !== fingerprint ||
    (idempotencyKey !== undefined && originalKey !== idempotencyKey) ||
    booking.channelId !== channelId ||
    booking.departureId !== departureId ||
    (holdId && booking.holdId !== holdId)
  ) {
    throw conflict(
      'This booking request does not match the original booking',
      {},
      {
        code: 'BOOKING_RETRY_MISMATCH',
      },
    );
  }

  return booking;
};

export const repeatedBooking = (orgId: string, request: BookingRequest) =>
  withOrg(orgId, (tx) => bookingForRetry(tx, request));

/** Orders retries on either identifier, even when two requests name different departures. */
export const lockBookingRequest = (tx: Tx, orgId: string, { input }: BookingRequest) => {
  const { idempotencyKey, holdId } = input;

  const resources = [
    ...(idempotencyKey ? [JSON.stringify(['booking key', orgId, idempotencyKey])] : []),
    ...(holdId ? [JSON.stringify(['booking hold', orgId, holdId])] : []),
  ].toSorted();

  return inOrder(resources, (resource) =>
    tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${resource}, 0))`),
  );
};
