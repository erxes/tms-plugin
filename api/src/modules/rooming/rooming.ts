import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { roomOccupants, rooms } from '#/db/schema/rooming.ts';
import { reads, writes } from '#/orpc.ts';
import { Passenger, visible } from '../bookings/model.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { Departure, loadDeparture } from '../departures/departures.ts';
import { Id } from '../shared.ts';
import { countsOf, Room, RoomCounts, roomsOf, Stay, staysOf, travellersOf } from './model.ts';
import { planRooms } from './plan.ts';
import { roomEdits } from './edits.ts';

const Rooming = z.object({
  departure: Departure,
  rooms: z.array(Room),
  /** Who travels, with their booking number; the documents only with the personal-data permission. */
  passengers: z.array(Passenger.extend({ bookingNumber: z.string() })),
  counts: RoomCounts,
  /** One list for each place the itinerary sleeps the group; empty when it names none. */
  stays: z.array(Stay),
});

/** The departure's rooming list: its rooms and who travels; a room shows only those still travelling. */
const get = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "Get a departure's rooming list: rooms with their occupants, the travelling passengers, rooms needed by type and the itinerary's stays",
  })
  .input(z.object({ departureId: Id }))
  .output(Rooming)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await loadDeparture(tx, input.departureId);

    const people = await travellersOf(tx, departure.id);
    const travelling = new Set(people.map((person) => person.id));
    const show = visible(member);

    return {
      departure,
      rooms: (await roomsOf(tx, departure.id)).map((room) => ({
        ...room,
        occupantIds: room.occupantIds.filter((id) => travelling.has(id)),
      })),
      passengers: people.map(show),
      counts: await countsOf(tx, departure.id),
      stays: await staysOf(tx, departure),
    };
  });

/** Rooms needed by type, for the departure panel and cost planning. */
const counts = reads(PERMISSIONS.view)
  .route({
    summary:
      "Count the rooms a departure needs by type: the saved rooming list's, or before one is saved, what the passengers asked for",
  })
  .input(z.object({ departureId: Id }))
  .output(RoomCounts)
  .handler(async ({ input, context: { tx } }) => {
    await loadDeparture(tx, input.departureId);

    return countsOf(tx, input.departureId);
  });

/** Takes out those no longer travelling, and the rooms only they were in; empty rooms staff added stay. */
const dropStale = async (tx: Tx, departureId: string) => {
  const travelling = new Set((await travellersOf(tx, departureId)).map((person) => person.id));
  const list = await roomsOf(tx, departureId);
  const gone = list.flatMap((room) => room.occupantIds.filter((id) => !travelling.has(id)));

  const emptied = list
    .filter(
      (room) => room.occupantIds.length && room.occupantIds.every((id) => !travelling.has(id)),
    )
    .map((room) => room.id);

  if (gone.length) await tx.delete(roomOccupants).where(inArray(roomOccupants.passengerId, gone));

  if (emptied.length) await tx.delete(rooms).where(inArray(rooms.id, emptied));
};

/**
 * Rooms everyone travelling who has no room yet. Rooms already on the list stay as they are,
 * so staff edits survive; only passengers who left are taken out. A new solo first fills a room
 * an unplanned single has alone, which becomes a twin.
 */
const generate = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      "Room every travelling passenger not yet in a room from their preferences, keeping the rooms already on a departure's list",
  })
  .input(z.object({ departureId: Id }))
  .output(z.object({ added: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.departureId);

    await dropStale(tx, departure.id);

    const current = await roomsOf(tx, departure.id);
    const placed = new Set(current.flatMap((room) => room.occupantIds));

    const waiting = (await travellersOf(tx, departure.id)).filter(
      (person) => !placed.has(person.id),
    );

    const alone = current.filter((room) => room.unplannedSingle && room.occupantIds.length === 1);

    const plan = planRooms(
      waiting,
      alone.map((room) => room.id),
    );

    if (plan.joins.length) {
      await tx
        .update(rooms)
        .set({ roomType: 'twin', unplannedSingle: false })
        .where(
          inArray(
            rooms.id,
            plan.joins.map((join) => join.roomId),
          ),
        );
      await tx
        .insert(roomOccupants)
        .values(plan.joins.map((join) => ({ orgId: member.orgId, ...join })));
    }

    const saved = plan.rooms.length
      ? await tx
          .insert(rooms)
          .values(
            plan.rooms.map((room, index) => ({
              orgId: member.orgId,
              departureId: departure.id,
              roomType: room.roomType,
              unplannedSingle: room.unplannedSingle,
              position: current.length + index,
            })),
          )
          .returning({ id: rooms.id })
      : [];

    const occupants = saved.flatMap((room, index) =>
      (plan.rooms[index]?.occupants ?? []).map((passengerId) => ({
        orgId: member.orgId,
        roomId: room.id,
        passengerId,
      })),
    );

    if (occupants.length) await tx.insert(roomOccupants).values(occupants);

    return { added: plan.rooms.length };
  });

export const roomingProcedures = { get, counts, generate, ...roomEdits };
