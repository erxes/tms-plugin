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
import { infantsTakeSeatsOf } from '../settings/settings.ts';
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
  seatsTakenBy,
  selectPassengers,
  takesSeat,
  typedDetails,
  visible,
} from './model.ts';
import { say } from '#/sentences.ts';

export const CHANGEABLE = new Set(['pending', 'on_hold', 'confirmed']);

/** The booking and its departure, locked, for a change to who travels. */
const lockForChange = async (tx: Tx, bookingId: string) => {
  const booking = await lockBooking(tx, bookingId);

  if (!CHANGEABLE.has(booking.status)) {
    throw conflict("Passengers of a {{status}} booking can't change", { status: booking.status });
  }

  return { booking, departure: await lockDeparture(tx, booking.departureId) };
};

/** Keeps the seats a booking takes equal to its passengers who take one (`seats`). */
const fitSeats = async (
  tx: Tx,
  booking: BookingRow,
  departure: Awaited<ReturnType<typeof lockDeparture>>,
  seats: number,
) => {
  if (booking.status === 'confirmed') {
    // Its passengers are counted already: only a seat more needs one.
    const current = seatsTakenBy(await passengersOf(tx, booking.id));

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
    summary: say(added ? 'passengerAdded' : 'passengerRemoved', {
      passenger: name,
      number: booking.number,
    }),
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

    // A traveller-only passenger is never looked up or made in core: their details stay here.
    const customer = fields.travellerOnly ? null : await resolveCustomer(member.orgId, fields);

    return withOrg(member.orgId, async (tx) => {
      const { booking, departure } = await lockForChange(tx, bookingId);
      const seat = takesSeat(fields.passengerType, await infantsTakeSeatsOf(tx));
      const seats = seatsTakenBy(await passengersOf(tx, booking.id));

      await fitSeats(tx, booking, departure, seats + (seat ? 1 : 0));

      if (customer) await linkCustomer(tx, member.orgId, customer, filled(fields));

      const [saved] = await tx
        .insert(passengers)
        .values({
          orgId: member.orgId,
          bookingId: booking.id,
          departureId: booking.departureId,
          customerId: customer?.id ?? null,
          travellerOnly: !customer,
          ...(!customer && typedDetails(fields)),
          passengerType: fields.passengerType,
          takesSeat: seat,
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
      "Change a passenger's type, room, roommate, requirements or travel details, or the name of a traveller who is not a customer; a new type or room type reprices the booking, and a type that changes whether they take a seat refits the departure",
  })
  .input(
    PassengerInput.omit({ customerId: true, email: true, phone: true }).extend({
      id: Id,
      /** Another passenger of the same booking to room with; null to clear. */
      shareWithId: Id.nullable().optional(),
    }),
  )
  .output(Passenger)
  .handler(async ({ input, context: { tx, member } }) => {
    assertPersonalAllowed(member, input);

    const {
      id,
      passengerType,
      roomType,
      shareWithId,
      specialRequirements,
      firstName,
      lastName,
      ...travel
    } = input;

    const current = await loadPassenger(tx, id);
    const { booking, departure } = await lockForChange(tx, current.bookingId);
    const renamed = firstName !== undefined || lastName !== undefined;

    // A customer's name is theirs, in core; a traveller-only passenger's is on the booking.
    if (renamed && !current.travellerOnly) {
      throw conflict("Change this passenger's name on their customer, in contacts");
    }

    // A new type takes a seat or not under today's setting; an unchanged one keeps its own.
    const seat =
      passengerType && passengerType !== current.passengerType
        ? takesSeat(passengerType, await infantsTakeSeatsOf(tx))
        : current.takesSeat;

    if (seat !== current.takesSeat) {
      const seats = seatsTakenBy(await passengersOf(tx, booking.id)) + (seat ? 1 : -1);

      if (seats === 0) throw conflict('A booking keeps at least one traveller who takes a seat');

      await fitSeats(tx, booking, departure, seats);
    }

    if (renamed) {
      await tx
        .update(passengers)
        .set({ typedFirstName: firstName, typedLastName: lastName })
        .where(eq(passengers.id, id));
    }

    if (shareWithId) await assertRoommate(tx, current, shareWithId);

    await tx
      .update(passengers)
      .set({
        passengerType,
        takesSeat: seat,
        roomType,
        shareWithId,
        specialRequirements,
        updatedAt: new Date(),
      })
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
    const people = await passengersOf(tx, booking.id);
    const seats = seatsTakenBy(people) - (current.takesSeat ? 1 : 0);

    if (people.length <= 1)
      throw conflict('A booking keeps at least one passenger: cancel the booking instead');

    if (seats === 0) throw conflict('A booking keeps at least one traveller who takes a seat');

    if (isOpen(booking)) await fitSeats(tx, booking, departure, seats);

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
