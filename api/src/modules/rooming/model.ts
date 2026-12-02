import { and, asc, eq, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { ROOM_TYPES } from '#/db/schema/bookings.ts';
import { bookings, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { itineraryDays } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { roomOccupants, rooms } from '#/db/schema/rooming.ts';
import { passengerColumns } from '../bookings/model.ts';
import { found } from '../shared.ts';
import { planRooms } from './plan.ts';

export const Room = createSelectSchema(rooms)
  .omit({ orgId: true })
  .extend({ occupantIds: z.array(z.string()) });

/** Rooms needed by type, and how many of the singles nobody asked for. */
export const RoomCounts = z.object({
  single: z.int(),
  twin: z.int(),
  double: z.int(),
  triple: z.int(),
  unplannedSingles: z.int(),
  /** False when no list is saved yet and the counts come from the passengers' preferences. */
  saved: z.boolean(),
});

/** A hotel or camp the group sleeps at, with its nights (the night of day N is its date). */
export const Stay = z.object({
  name: z.string(),
  /** The supplier the itinerary books the nights with, when it names one. */
  supplierName: z.string().nullable(),
  nights: z.array(z.object({ dayNumber: z.int(), date: z.string() })),
});

/** Passengers of the departure's seat-taking bookings, as the manifest has them, in booking order. */
export const travellersOf = (tx: Tx, departureId: string) =>
  tx
    .select({ ...passengerColumns, bookingNumber: bookings.number })
    .from(passengers)
    .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
    .leftJoin(customers, eq(customers.customerId, passengers.customerId))
    .where(and(eq(passengers.departureId, departureId), inArray(bookings.status, [...SEAT_TAKING])))
    .orderBy(asc(bookings.createdAt), asc(passengers.createdAt), asc(passengers.id));

/** The departure's rooms in list order, each with who is in it. */
export const roomsOf = async (tx: Tx, departureId: string) => {
  const list = await tx
    .select()
    .from(rooms)
    .where(eq(rooms.departureId, departureId))
    .orderBy(asc(rooms.position), asc(rooms.createdAt));

  const occupants = list.length
    ? await tx
        .select({ roomId: roomOccupants.roomId, passengerId: roomOccupants.passengerId })
        .from(roomOccupants)
        .where(
          inArray(
            roomOccupants.roomId,
            list.map((room) => room.id),
          ),
        )
        .orderBy(asc(roomOccupants.createdAt))
    : [];

  const byRoom = Map.groupBy(occupants, (occupant) => occupant.roomId);

  return list.map(({ orgId: _, ...room }) => ({
    ...room,
    occupantIds: (byRoom.get(room.id) ?? []).map((occupant) => occupant.passengerId),
  }));
};

export const loadRoom = async (tx: Tx, id: string) =>
  found((await tx.select().from(rooms).where(eq(rooms.id, id)).for('update'))[0], 'No such room');

const counted = (list: { roomType: (typeof ROOM_TYPES)[number]; unplannedSingle: boolean }[]) => ({
  single: list.filter((room) => room.roomType === 'single').length,
  twin: list.filter((room) => room.roomType === 'twin').length,
  double: list.filter((room) => room.roomType === 'double').length,
  triple: list.filter((room) => room.roomType === 'triple').length,
  unplannedSingles: list.filter((room) => room.unplannedSingle).length,
});

/** The saved list's rooms, or before one is saved, the rooms the preferences would need. */
export const countsOf = async (tx: Tx, departureId: string) => {
  const saved = await roomsOf(tx, departureId);

  if (saved.length) return { ...counted(saved), saved: true };

  const travellers = await travellersOf(tx, departureId);

  return { ...counted(planRooms(travellers).rooms), saved: false };
};

const nightOf = (startDate: string, dayNumber: number) => {
  const date = new Date(`${startDate}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + dayNumber - 1);

  return date.toISOString().slice(0, 10);
};

/**
 * Where the group sleeps, from the itinerary's days that name an accommodation or a supplier:
 * one rooming list goes to each. Empty when the itinerary names none.
 */
export const staysOf = async (
  tx: Tx,
  departure: { itineraryId: string | null; startDate: string },
) => {
  if (!departure.itineraryId) return [];

  const days = await tx
    .select({
      dayNumber: itineraryDays.dayNumber,
      accommodation: itineraryDays.accommodation,
      supplierName: suppliers.name,
    })
    .from(itineraryDays)
    .leftJoin(suppliers, eq(suppliers.id, itineraryDays.supplierId))
    .where(eq(itineraryDays.itineraryId, departure.itineraryId))
    .orderBy(asc(itineraryDays.dayNumber), asc(itineraryDays.position));

  const slept = days.filter((day) => day.accommodation.trim());
  const byPlace = Map.groupBy(slept, (day) => day.accommodation.trim());

  return [...byPlace.values()].flatMap((nights) => {
    const [first] = nights;

    if (!first) return [];

    return [
      {
        name: first.accommodation.trim(),
        supplierName: nights.find((night) => night.supplierName)?.supplierName ?? null,
        nights: [...new Set(nights.map((night) => night.dayNumber))].map((dayNumber) => ({
          dayNumber,
          date: nightOf(departure.startDate, dayNumber),
        })),
      },
    ];
  });
};
