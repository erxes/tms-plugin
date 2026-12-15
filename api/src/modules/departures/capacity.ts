import { and, count, eq, getTableColumns, gt, inArray, lte, ne, sql, sum } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { bookings, holds, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { conflict, found } from '../shared.ts';
import { say } from '#/sentences.ts';

// Seats are never stored as counters. A departure's taken seats are its
// confirmed passengers who take a seat plus its live holds, counted while its row is locked,
// so two bookings can't both take the last seat.

const { orgId, ...columns } = getTableColumns(departures);

export type DepartureRow = Omit<typeof departures.$inferSelect, 'orgId'>;

/** Only the booking for this accepted private trip can use its closed departure. */
export const acceptsAgreedBooking = (departure: DepartureRow, quotationId: string | null) =>
  departure.status === 'closed' && quotationId !== null && departure.fitPlanReviewedAt !== null;

const releaseLapsed = async (tx: Tx, departureId: string) => {
  const lapsed = await tx
    .update(holds)
    .set({ status: 'released' })
    .where(
      and(
        eq(holds.departureId, departureId),
        eq(holds.status, 'active'),
        lte(holds.expiresAt, sql`now()`),
      ),
    )
    .returning({
      id: holds.id,
      orgId: holds.orgId,
      channelId: holds.channelId,
      seats: holds.seats,
    });

  if (!lapsed.length) return;

  const waiting = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        inArray(
          bookings.holdId,
          lapsed.map((hold) => hold.id),
        ),
        eq(bookings.status, 'on_hold'),
      ),
    )
    .for('update', { skipLocked: true });

  if (waiting.length) {
    await tx
      .update(bookings)
      .set({ status: 'pending' })
      .where(
        inArray(
          bookings.id,
          waiting.map((booking) => booking.id),
        ),
      );
  }

  await inOrder(lapsed, (hold) =>
    publishEvent(tx, {
      orgId: hold.orgId,
      type: 'tms.hold.released',
      entityType: 'departure',
      entityId: departureId,
      payload: {
        holdId: hold.id,
        departureId,
        channelId: hold.channelId,
        seats: hold.seats,
        lapsed: true,
      },
      summary: say('seatsLapsed', { seats: hold.seats }),
    }),
  );
};

export const lockDeparture = async (tx: Tx, id: string) => {
  const departure = found(
    (await tx.select(columns).from(departures).where(eq(departures.id, id)).for('update'))[0],
    'No such departure',
  );

  await releaseLapsed(tx, id);

  return departure;
};

export interface Except {
  holdId?: string | null;
  bookingId?: string | null;
}

export interface Seats {
  confirmed: number;
  held: number;
}

/** Count all confirmed travellers and the subset that occupies seats. */
export const confirmedPassengerCounts = (
  tx: Tx,
  departureIds: string[],
  except: Except = {},
  channelId?: string,
) =>
  tx
    .select({
      departureId: bookings.departureId,
      passengers: count(passengers.id),
      seats: sql<number>`count(*) filter (where ${passengers.takesSeat})`.mapWith(Number),
    })
    .from(passengers)
    .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
    .where(
      and(
        inArray(bookings.departureId, departureIds),
        inArray(bookings.status, [...SEAT_TAKING]),
        except.bookingId ? ne(bookings.id, except.bookingId) : undefined,
        channelId ? eq(bookings.channelId, channelId) : undefined,
      ),
    )
    .groupBy(bookings.departureId);

/** Confirmed seat-taking passengers and live holds per departure: all of them, or one sales channel's. */
export const seatCounts = async (
  tx: Tx,
  departureIds: string[],
  except: Except = {},
  channelId?: string,
) => {
  const counts = new Map<string, Seats>(departureIds.map((id) => [id, { confirmed: 0, held: 0 }]));

  if (!departureIds.length) return counts;

  const confirmed = await confirmedPassengerCounts(tx, departureIds, except, channelId);

  const held = await tx
    .select({ departureId: holds.departureId, seats: sum(holds.seats).mapWith(Number) })
    .from(holds)
    .where(
      and(
        inArray(holds.departureId, departureIds),
        eq(holds.status, 'active'),
        gt(holds.expiresAt, sql`now()`),
        except.holdId ? ne(holds.id, except.holdId) : undefined,
        channelId ? eq(holds.channelId, channelId) : undefined,
      ),
    )
    .groupBy(holds.departureId);

  for (const row of confirmed) counts.set(row.departureId, { confirmed: row.seats, held: 0 });

  for (const row of held) {
    const seats = counts.get(row.departureId) ?? { confirmed: 0, held: 0 };

    counts.set(row.departureId, { ...seats, held: row.seats });
  }

  return counts;
};

export const seatsOf = async (tx: Tx, departureId: string, except: Except = {}) =>
  (await seatCounts(tx, [departureId], except)).get(departureId) ?? { confirmed: 0, held: 0 };

/** What a list shows: the departure with its seat counts. */
export const withSeats = <T extends DepartureRow>(departure: T, seats: Seats) => {
  const available = Math.max(departure.capacity - seats.confirmed - seats.held, 0);

  return {
    ...departure,
    confirmedSeats: seats.confirmed,
    heldSeats: seats.held,
    availableSeats: available,
    soldOut: available === 0,
  };
};

/** Whether new seats may be sold now: open for sale and before the cutoff. */
/**
 * When a hold made now lapses: after `minutes`, but never past the departure's sales cutoff, so
 * held seats can't be confirmed once sales have closed.
 */
export const holdExpiry = (departure: Pick<DepartureRow, 'bookingCutoff'>, minutes: number) =>
  sql<Date>`least(now() + make_interval(mins => ${minutes}), ${departure.bookingCutoff?.toISOString() ?? null}::timestamptz)`;

export const assertOnSale = (departure: DepartureRow) => {
  if (departure.status !== 'open') {
    throw conflict(
      'Departure {{code}} is not open for sale',
      { code: departure.code },
      {
        status: departure.status,
      },
    );
  }

  if (departure.bookingCutoff && departure.bookingCutoff.getTime() <= Date.now()) {
    throw conflict('Bookings for {{code}} closed at its cutoff', { code: departure.code });
  }
};

/**
 * Throws SOLD_OUT unless `seats` more fit, beside everything else the
 * departure holds (minus `except`). Call it with the departure locked.
 */
export const assertSeats = async (
  tx: Tx,
  departure: DepartureRow,
  seats: number,
  except: Except = {},
) => {
  const taken = await seatsOf(tx, departure.id, except);
  const available = departure.capacity - taken.confirmed - taken.held;

  if (seats > available) {
    throw conflict(
      available === 1
        ? 'Only 1 seat is left on {{code}}'
        : available > 0
          ? 'Only {{available}} seats are left on {{code}}'
          : 'Departure {{code}} is sold out',
      { code: departure.code, available: Math.max(available, 0) },
      { code: 'SOLD_OUT', available: Math.max(available, 0), requested: seats },
    );
  }
};

/** Lock the pair consistently and keep a reviewed FIT booking on its original private departure. */
export const lockBookingMove = async (
  tx: Tx,
  booking: { departureId: string; tourId: string; quotationId: string | null },
  targetId: string,
) => {
  const [first, second] = [booking.departureId, targetId].toSorted();
  const locked = [await lockDeparture(tx, first ?? ''), await lockDeparture(tx, second ?? '')];

  if (
    booking.quotationId &&
    locked.some((row) => row.id === booking.departureId && row.fitPlanReviewedAt)
  )
    throw conflict('Reschedule the private departure to change the dates of this quoted booking');

  const target = found(
    locked.find((row) => row.id === targetId),
    'No such departure',
  );

  if (target.tourId !== booking.tourId)
    throw conflict('Move a booking only to a departure of the same tour');

  return target;
};
