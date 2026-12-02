import { and, count, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings, passengers, ROOM_TYPES, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { roomOccupants, rooms } from '#/db/schema/rooming.ts';
import { writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { conflict, found, Id, Short } from '../shared.ts';
import { loadRoom, Room, roomsOf } from './model.ts';
import { ROOM_CAPACITY } from './plan.ts';

const roomOf = async (tx: Tx, id: string) =>
  found(
    (await roomsOf(tx, (await loadRoom(tx, id)).departureId)).find((room) => room.id === id),
    'No such room',
  );

const occupantsIn = async (tx: Tx, roomId: string) =>
  (
    await tx.select({ count: count() }).from(roomOccupants).where(eq(roomOccupants.roomId, roomId))
  )[0]?.count ?? 0;

const assertFits = (roomType: (typeof ROOM_TYPES)[number], occupants: number) => {
  if (occupants > ROOM_CAPACITY[roomType]) {
    throw conflict('A {{roomType}} room sleeps {{capacity}}', {
      roomType,
      capacity: ROOM_CAPACITY[roomType],
    });
  }
};

const addRoom = writes(PERMISSIONS.operationManage)
  .route({ summary: "Add an empty room to a departure's rooming list" })
  .input(z.object({ departureId: Id, roomType: z.enum(ROOM_TYPES), label: Short.default('') }))
  .output(Room)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.departureId);
    const position = (await roomsOf(tx, departure.id)).length;

    const [room] = await tx
      .insert(rooms)
      .values({ orgId: member.orgId, ...input, position })
      .returning({ id: rooms.id });

    return roomOf(tx, found(room, 'The room was not saved').id);
  });

/** A room's type or number; a room that gets a planned type stops being an unplanned single. */
const updateRoom = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      "Change a room's type, number or name, or whether it is an unplanned single staff charge or waive",
  })
  .input(
    z.object({
      id: Id,
      roomType: z.enum(ROOM_TYPES).optional(),
      label: Short.optional(),
      unplannedSingle: z.boolean().optional(),
    }),
  )
  .output(Room)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const room = await loadRoom(tx, id);
    const roomType = fields.roomType ?? room.roomType;

    assertFits(roomType, await occupantsIn(tx, id));

    await tx
      .update(rooms)
      .set({
        ...fields,
        unplannedSingle: roomType === 'single' && (fields.unplannedSingle ?? room.unplannedSingle),
      })
      .where(eq(rooms.id, id));

    return roomOf(tx, id);
  });

/** Takes a room off the list; whoever was in it waits for a room again. */
const removeRoom = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      "Remove a room from a departure's rooming list; its occupants have no room until moved",
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const room = await loadRoom(tx, input.id);

    await tx.delete(rooms).where(eq(rooms.id, room.id));

    return { id: room.id };
  });

/** Moves a travelling passenger into a room of their departure with a free bed, or out of any room. */
const move = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      "Move a passenger into a room of their departure's rooming list with a free bed, or out of their room (roomId null)",
  })
  .input(z.object({ passengerId: Id, roomId: Id.nullable() }))
  .output(z.object({ passengerId: z.string(), roomId: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const [passenger] = await tx
      .select({ id: passengers.id, departureId: passengers.departureId })
      .from(passengers)
      .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
      .where(and(eq(passengers.id, input.passengerId), inArray(bookings.status, [...SEAT_TAKING])));

    const traveller = found(passenger, 'No such passenger on a confirmed booking');

    await tx.delete(roomOccupants).where(eq(roomOccupants.passengerId, traveller.id));

    if (input.roomId) {
      const room = await loadRoom(tx, input.roomId);

      if (room.departureId !== traveller.departureId) {
        throw conflict('That room is on another departure');
      }

      assertFits(room.roomType, (await occupantsIn(tx, room.id)) + 1);

      await tx
        .insert(roomOccupants)
        .values({ orgId: member.orgId, roomId: room.id, passengerId: traveller.id });
    }

    return { passengerId: traveller.id, roomId: input.roomId };
  });

export const roomEdits = { addRoom, updateRoom, removeRoom, move };
