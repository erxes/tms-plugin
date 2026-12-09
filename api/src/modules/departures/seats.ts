import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { writes } from '#/orpc.ts';
import { say } from '#/sentences.ts';
import { conflict, Id } from '../shared.ts';
import { lockDeparture, seatsOf } from './capacity.ts';
import { checkParticipants, Departure, loadDeparture } from './departures.ts';

/** Never below the seats already taken. */
const setCapacity = writes(PERMISSIONS.departureManage)
  .route({ summary: "Change a departure's seats, never below those already confirmed or held" })
  .input(z.object({ id: Id, capacity: z.int().min(1).max(100_000) }))
  .output(Departure)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.id);
    const seats = await seatsOf(tx, departure.id);

    const taken = seats.confirmed + seats.held;

    if (input.capacity < taken) {
      throw conflict(
        taken === 1
          ? '1 seat is already taken or held'
          : '{{taken}} seats are already taken or held',
        { taken },
      );
    }

    checkParticipants(departure.minParticipants, input.capacity);

    await tx
      .update(departures)
      .set({ capacity: input.capacity })
      .where(eq(departures.id, departure.id));
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.departure.capacity_changed',
      entityType: 'departure',
      entityId: departure.id,
      payload: { departureId: departure.id, from: departure.capacity, to: input.capacity },
      summary: say('departureSeats', {
        departure: departure.code,
        from: departure.capacity,
        to: input.capacity,
      }),
      actorUserId: member.userId,
    });

    return loadDeparture(tx, departure.id);
  });

export const departureSeats = { setCapacity };
