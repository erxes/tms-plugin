import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { passengers } from '#/db/schema/bookings.ts';
import { writes } from '#/orpc.ts';
import { assertSeats, lockDeparture } from '../departures/capacity.ts';
import { assertAllocation } from '../distribution/allocation.ts';
import { conflict, found, Id } from '../shared.ts';
import { isLive, loadHold, resizeHold } from './holds.ts';
import {
  assertPersonalAllowed,
  type BookingRow,
  isOpen,
  lockBooking,
  Passenger,
  PassengerInput,
  passengerColumns,
  passengersOf,
  reprice,
  visible,
} from './model.ts';

const CHANGEABLE = new Set(['pending', 'on_hold', 'confirmed']);

/** The booking and its departure, locked, for a change to who travels. */
const lockForChange = async (tx: Tx, bookingId: string) => {
  const booking = await lockBooking(tx, bookingId);

  if (!CHANGEABLE.has(booking.status)) {
    throw conflict(`Passengers of a ${booking.status.replace('_', ' ')} booking can't change`);
  }

  return { booking, departure: await lockDeparture(tx, booking.departureId) };
};

/** Keeps the seats a booking takes equal to its passengers. */
const fitSeats = async (
  tx: Tx,
  booking: BookingRow,
  departure: Awaited<ReturnType<typeof lockDeparture>>,
  seats: number,
) => {
  if (booking.status === 'confirmed') {
    // Its other passengers are counted already: only a new one needs a seat.
    const current = (await passengersOf(tx, booking.id)).length;

    if (seats > current) {
      await assertSeats(tx, departure, seats - current);

      if (booking.channelId) {
        await assertAllocation(tx, booking.channelId, departure, seats - current);
      }
    }

    return;
  }

  const hold = booking.holdId ? await loadHold(tx, booking.holdId) : null;

  if (hold && isLive(hold)) await resizeHold(tx, hold, seats);
};

const passengerEvent = (
  member: PluginMember,
  booking: BookingRow,
  passengerId: string,
  added: boolean,
) => ({
  orgId: member.orgId,
  type: added
    ? ('tms.booking.passenger_added' as const)
    : ('tms.booking.passenger_removed' as const),
  entityType: 'booking',
  entityId: booking.id,
  customerId: booking.customerId,
  payload: { bookingId: booking.id, passengerId, departureId: booking.departureId },
  actorUserId: member.userId,
});

const add = writes(PERMISSIONS.bookingManage)
  .input(PassengerInput.extend({ bookingId: Id }))
  .output(Passenger)
  .handler(async ({ input: { bookingId, ...fields }, context: { tx, member } }) => {
    assertPersonalAllowed(member, fields);

    const { booking, departure } = await lockForChange(tx, bookingId);
    const count = (await passengersOf(tx, booking.id)).length;

    await fitSeats(tx, booking, departure, count + 1);

    const [saved] = await tx
      .insert(passengers)
      .values({
        ...fields,
        orgId: member.orgId,
        bookingId: booking.id,
        departureId: booking.departureId,
      })
      .returning(passengerColumns);

    const passenger = found(saved, 'The passenger was not saved');

    await reprice(tx, booking, departure.startDate);
    await publishEvent(tx, passengerEvent(member, booking, passenger.id, true));

    return visible(member)(passenger);
  });

const loadPassenger = async (tx: Tx, id: string) =>
  found(
    (await tx.select(passengerColumns).from(passengers).where(eq(passengers.id, id)))[0],
    'No such passenger',
  );

const update = writes(PERMISSIONS.bookingManage)
  .input(PassengerInput.partial().extend({ id: Id }))
  .output(Passenger)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    assertPersonalAllowed(member, fields);

    const current = await loadPassenger(tx, id);
    const { booking, departure } = await lockForChange(tx, current.bookingId);

    const [saved] = await tx
      .update(passengers)
      .set(fields)
      .where(eq(passengers.id, id))
      .returning(passengerColumns);

    if (fields.passengerType !== undefined || fields.singleRoom !== undefined) {
      await reprice(tx, booking, departure.startDate);
    }

    return visible(member)(found(saved, 'No such passenger'));
  });

const remove = writes(PERMISSIONS.bookingManage)
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const current = await loadPassenger(tx, input.id);
    const { booking, departure } = await lockForChange(tx, current.bookingId);
    const count = (await passengersOf(tx, booking.id)).length;

    if (count <= 1)
      throw conflict('A booking keeps at least one passenger: cancel the booking instead');

    if (isOpen(booking)) await fitSeats(tx, booking, departure, count - 1);

    await tx.delete(passengers).where(eq(passengers.id, current.id));
    await reprice(tx, booking, departure.startDate);
    await publishEvent(tx, passengerEvent(member, booking, current.id, false));

    return { id: current.id };
  });

export const passengerProcedures = { add, update, remove };
