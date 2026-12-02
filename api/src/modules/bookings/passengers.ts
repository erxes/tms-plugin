import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, type TmsEvent } from '#/db/outbox.ts';
import { passengers } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { callsCore, writes } from '#/orpc.ts';
import { filled, linkCustomer, resolveCustomer } from '../customers/link.ts';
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
  type PassengerRow,
  passengersOf,
  reprice,
  selectPassengers,
  visible,
} from './model.ts';

export const CHANGEABLE = new Set(['pending', 'on_hold', 'confirmed']);

/** The booking and its departure, locked, for a change to who travels. */
const lockForChange = async (tx: Tx, bookingId: string) => {
  const booking = await lockBooking(tx, bookingId);

  if (!CHANGEABLE.has(booking.status)) {
    throw conflict("Passengers of a {{status}} booking can't change", { status: booking.status });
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
  passenger: PassengerRow,
  added: boolean,
): TmsEvent<'tms.booking.passenger_added' | 'tms.booking.passenger_removed'> => {
  const name = `${passenger.firstName} ${passenger.lastName}`.trim();

  return {
    orgId: member.orgId,
    type: added ? 'tms.booking.passenger_added' : 'tms.booking.passenger_removed',
    entityType: 'booking',
    entityId: booking.id,
    customerId: booking.customerId,
    payload: {
      bookingId: booking.id,
      passengerId: passenger.id,
      customerId: passenger.customerId,
      departureId: booking.departureId,
    },
    summary: added
      ? `Added ${name} to booking ${booking.number}`
      : `Removed ${name} from booking ${booking.number}`,
    actorUserId: member.userId,
  };
};

const loadPassenger = async (tx: Tx, id: string) =>
  found((await selectPassengers(tx).where(eq(passengers.id, id)))[0], 'No such passenger');

const add = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Add a passenger to a booking, linking a core customer, taking a seat and repricing it',
  })
  .input(PassengerInput.extend({ bookingId: Id }))
  .output(Passenger)
  .handler(async ({ input: { bookingId, ...fields }, context: { member } }) => {
    assertPersonalAllowed(member, fields);

    const customer = await resolveCustomer(member.orgId, fields);

    return withOrg(member.orgId, async (tx) => {
      const { booking, departure } = await lockForChange(tx, bookingId);
      const count = (await passengersOf(tx, booking.id)).length;

      await fitSeats(tx, booking, departure, count + 1);
      await linkCustomer(tx, member.orgId, customer, filled(fields));

      const [saved] = await tx
        .insert(passengers)
        .values({
          orgId: member.orgId,
          bookingId: booking.id,
          departureId: booking.departureId,
          customerId: customer.id,
          passengerType: fields.passengerType,
          roomType: fields.roomType,
          specialRequirements: fields.specialRequirements,
        })
        .returning({ id: passengers.id });

      const passenger = found(saved, 'The passenger was not saved');

      await reprice(tx, booking, departure.startDate);

      const row = await loadPassenger(tx, passenger.id);

      await publishEvent(tx, passengerEvent(member, booking, row, true));

      return visible(member)(row);
    });
  });

/** A roommate is another passenger of the same booking. */
const assertRoommate = async (tx: Tx, passenger: PassengerRow, roommateId: string) => {
  const [roommate] = await tx
    .select({ bookingId: passengers.bookingId })
    .from(passengers)
    .where(eq(passengers.id, roommateId));

  if (roommateId === passenger.id || roommate?.bookingId !== passenger.bookingId) {
    throw conflict('A passenger shares a room with another passenger of the same booking');
  }
};

const update = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Change a passenger's type, room, roommate, requirements or travel details; a new type or room type reprices the booking",
  })
  .input(
    PassengerInput.omit({
      customerId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
    }).extend({
      id: Id,
      /** Another passenger of the same booking to room with; null to clear. */
      shareWithId: Id.nullable().optional(),
    }),
  )
  .output(Passenger)
  .handler(async ({ input, context: { tx, member } }) => {
    assertPersonalAllowed(member, input);

    const { id, passengerType, roomType, shareWithId, specialRequirements, ...travel } = input;
    const current = await loadPassenger(tx, id);
    const { booking, departure } = await lockForChange(tx, current.bookingId);

    if (shareWithId) await assertRoommate(tx, current, shareWithId);

    await tx
      .update(passengers)
      .set({ passengerType, roomType, shareWithId, specialRequirements, updatedAt: new Date() })
      .where(eq(passengers.id, id));

    const changesTravel = Object.values(travel).some((value) => value !== undefined);

    // A linked passenger's details are the customer's; one with no customer (core deleted it,
    // or it waits for the link job) keeps its own.
    if (changesTravel && current.customerId) {
      await tx.update(customers).set(travel).where(eq(customers.customerId, current.customerId));
    } else if (changesTravel) {
      await tx
        .update(passengers)
        .set({
          typedBirthDate: travel.birthDate,
          typedNationality: travel.nationality,
          typedDocumentType: travel.documentType,
          typedDocumentNumber: travel.documentNumber,
          typedDocumentExpiry: travel.documentExpiry,
          typedEmergencyContact: travel.emergencyContact,
          typedDietaryRequirements: travel.dietaryRequirements,
        })
        .where(eq(passengers.id, id));
    }

    if (passengerType !== undefined || roomType !== undefined) {
      await reprice(tx, booking, departure.startDate);
    }

    return visible(member)(await loadPassenger(tx, id));
  });

const remove = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Remove a passenger from a booking, freeing a held seat and repricing it; the last passenger cannot be removed',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const current = await loadPassenger(tx, input.id);
    const { booking, departure } = await lockForChange(tx, current.bookingId);
    const count = (await passengersOf(tx, booking.id)).length;

    if (count <= 1)
      throw conflict('A booking keeps at least one passenger: cancel the booking instead');

    if (isOpen(booking)) await fitSeats(tx, booking, departure, count - 1);

    await tx
      .update(passengers)
      .set({ shareWithId: null })
      .where(eq(passengers.shareWithId, current.id));
    await tx.delete(passengers).where(eq(passengers.id, current.id));
    await reprice(tx, booking, departure.startDate);
    await publishEvent(tx, passengerEvent(member, booking, current, false));

    return { id: current.id };
  });

export const passengerProcedures = { add, update, remove };
