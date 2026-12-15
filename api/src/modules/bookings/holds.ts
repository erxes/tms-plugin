import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { holds } from '#/db/schema/bookings.ts';
import { reads, writes } from '#/orpc.ts';
import { assertOnSale, assertSeats, lockDeparture } from '../departures/capacity.ts';
import { assertAllocation, assertChannelSells } from '../distribution/allocation.ts';
import { settingsOf } from '../settings/settings.ts';
import { conflict, found, Id } from '../shared.ts';
import { say } from '#/sentences.ts';

const { orgId, ...columns } = getTableColumns(holds);

export const holdColumns = columns;

export const Hold = createSelectSchema(holds).omit({ orgId: true }).extend({ live: z.boolean() });

export type HoldRow = Omit<typeof holds.$inferSelect, 'orgId'>;

/** A hold keeps seats while it is active and unexpired. */
export const isLive = (hold: Pick<HoldRow, 'status' | 'expiresAt'>) =>
  hold.status === 'active' && hold.expiresAt.getTime() > Date.now();

export const shown = <T extends HoldRow>(hold: T) => ({ ...hold, live: isLive(hold) });

export const loadHold = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(holds).where(eq(holds.id, id)))[0], 'No such hold');

export const IdempotencyKey = z.string().trim().min(8).max(200);

export interface HoldRequest {
  departureId: string;
  seats: number;
  minutes?: number;
  idempotencyKey?: string;
  channelId?: string | null;
}

/**
 * Keeps seats on an open departure for a while. With the departure locked,
 * a repeated idempotency key returns the first hold instead of a second one.
 */
export const placeHold = async (tx: Tx, member: PluginMember, request: HoldRequest) => {
  const departure = await lockDeparture(tx, request.departureId);

  if (request.idempotencyKey) {
    const [same] = await tx
      .select(columns)
      .from(holds)
      .where(eq(holds.idempotencyKey, request.idempotencyKey));

    if (same) return same;
  }

  assertOnSale(departure);
  await assertSeats(tx, departure, request.seats);

  if (request.channelId) {
    await assertChannelSells(tx, request.channelId, departure, request.seats);
  }

  const minutes = request.minutes ?? (await settingsOf(tx, member.orgId)).holdMinutes;

  const [saved] = await tx
    .insert(holds)
    .values({
      orgId: member.orgId,
      departureId: departure.id,
      channelId: request.channelId,
      seats: request.seats,
      expiresAt: sql`now() + make_interval(mins => ${minutes})`,
      idempotencyKey: request.idempotencyKey,
      createdBy: member.userId,
    })
    .returning(columns);

  const hold = found(saved, 'The hold was not saved');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.hold.created',
    entityType: 'departure',
    entityId: departure.id,
    payload: {
      holdId: hold.id,
      departureId: departure.id,
      channelId: hold.channelId,
      seats: hold.seats,
      expiresAt: hold.expiresAt.toISOString(),
    },
    summary: say('seatsHeld', { departure: departure.code, seats: hold.seats }),
    actorUserId: member.userId,
  });

  return hold;
};

/** Gives an active hold's seats back. Releasing twice is harmless. */
export const releaseHold = async (tx: Tx, member: PluginMember, id: string) => {
  const [released] = await tx
    .update(holds)
    .set({ status: 'released' })
    .where(and(eq(holds.id, id), eq(holds.status, 'active')))
    .returning(columns);

  if (released) {
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.hold.released',
      entityType: 'departure',
      entityId: released.departureId,
      payload: {
        holdId: released.id,
        departureId: released.departureId,
        channelId: released.channelId,
        seats: released.seats,
        lapsed: false,
      },
      summary: say('seatsReleased', { seats: released.seats }),
      actorUserId: member.userId,
    });
  }

  return released ?? loadHold(tx, id);
};

/** Grows or shrinks a live hold to `seats`, with the departure locked. */
export const resizeHold = async (tx: Tx, hold: HoldRow, seats: number) => {
  const departure = await lockDeparture(tx, hold.departureId);

  if (seats > hold.seats) {
    await assertSeats(tx, departure, seats, { holdId: hold.id });

    if (hold.channelId) {
      await assertAllocation(tx, hold.channelId, departure, seats, { holdId: hold.id });
    }
  }

  await tx.update(holds).set({ seats }).where(eq(holds.id, hold.id));
};

export const HoldInput = z.object({
  departureId: Id,
  seats: z.int().min(1).max(1000),
  minutes: z
    .int()
    .min(1)
    .max(60 * 24 * 14)
    .optional(),
  idempotencyKey: IdempotencyKey.optional(),
});

const create = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Hold seats on an on-sale departure for some minutes (org default if unset); a repeated idempotency key returns the first hold',
  })
  .input(HoldInput)
  .output(Hold)
  .handler(async ({ input, context: { tx, member } }) => shown(await placeHold(tx, member, input)));

const get = reads(PERMISSIONS.bookingView)
  .route({
    summary: 'Get one seat hold by id, with whether it is still live (active and unexpired)',
  })
  .input(z.object({ id: Id }))
  .output(Hold)
  .handler(async ({ input, context: { tx } }) => shown(await loadHold(tx, input.id)));

const release = writes(PERMISSIONS.bookingManage)
  .route({
    summary: 'Release an active hold and free its seats; a hold that became a booking is refused',
  })
  .input(z.object({ id: Id }))
  .output(Hold)
  .handler(async ({ input, context: { tx, member } }) => {
    const hold = await loadHold(tx, input.id);

    if (hold.status === 'confirmed')
      throw conflict('This hold became a booking: cancel the booking');

    return shown(await releaseHold(tx, member, hold.id));
  });

export const holdProcedures = { create, get, release };
