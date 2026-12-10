import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import type { PayloadOf } from '#/timelines.ts';
import type { DEPARTURE_STATUSES } from '#/db/schema/catalog.ts';
import { departures } from '#/db/schema/catalog.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { assignments } from '#/db/schema/operations.ts';
import { writes } from '#/orpc.ts';
import { cancelBookings, Reason } from '../bookings/lifecycle.ts';
import { bookingColumns } from '../bookings/model.ts';
import { lockDepartureResources } from '../resources/resource-lock.ts';
import { readinessOf } from '../operations/readiness-data.ts';
import { dropProperties } from '../properties/properties.ts';
import { conflict, Id } from '../shared.ts';
import { closeDepartureFollowUps } from '../suppliers/follow-up-tasks.ts';
import { loadTour } from '../tours/tours.ts';
import { type DepartureRow, lockDeparture, seatsOf } from './capacity.ts';
import { Departure, loadDeparture } from './departures.ts';
import { say } from '#/sentences.ts';

type Status = (typeof DEPARTURE_STATUSES)[number];

/** Which statuses each move starts from. */
const MOVES = {
  open: ['draft', 'closed'],
  close: ['open'],
  start: ['open', 'closed'],
  complete: ['in_progress'],
  cancel: ['draft', 'open', 'closed'],
} as const satisfies Record<string, readonly Status[]>;

type Move = keyof typeof MOVES;

const assertMove = (departure: DepartureRow, move: Move) => {
  if (!(MOVES[move] as readonly Status[]).includes(departure.status)) {
    throw conflict(`A {{status}} departure can't ${move}`, { status: departure.status });
  }
};

const setStatus = async (
  tx: Tx,
  id: string,
  status: Status,
  extra: Partial<typeof departures.$inferInsert> = {},
) => {
  await tx
    .update(departures)
    .set({ ...extra, status })
    .where(eq(departures.id, id));
};

/** Each event's sentence on the timeline, which core shows in the member's language. */
const SUMMARIES = {
  'tms.departure.started': 'departureStarted',
  'tms.departure.completed': 'departureCompleted',
  'tms.departure.cancelled': 'departureCancelled',
} as const;

const placeOf = (departure: DepartureRow) => ({
  departureId: departure.id,
  tourId: departure.tourId,
  startDate: departure.startDate,
});

const announce = <Type extends keyof typeof SUMMARIES>(
  tx: Tx,
  member: PluginMember,
  departure: DepartureRow,
  type: Type,
  payload: PayloadOf<Type>,
  why = '',
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'departure',
    entityId: departure.id,
    payload,
    summary: say(SUMMARIES[type], { departure: departure.code, reason: why }),
    actorUserId: member.userId,
  });

const moveTo = (
  permission: Permission,
  move: Move,
  run: (tx: Tx, member: PluginMember, departure: DepartureRow) => Promise<void>,
) =>
  writes(permission)
    .input(z.object({ id: Id }))
    .output(Departure)
    .handler(async ({ input, context: { tx, member } }) => {
      const departure = await lockDeparture(tx, input.id);

      assertMove(departure, move);
      await run(tx, member, departure);

      return loadDeparture(tx, departure.id);
    });

/** On sale: the tour must be published. */
const open = moveTo(PERMISSIONS.departureManage, 'open', async (tx, _member, departure) => {
  if (departure.fitPlanReviewedAt)
    throw conflict('A departure planned from a quotation stays closed to sales');

  const tour = await loadTour(tx, departure.tourId);

  if (tour.status !== 'published') throw conflict('Publish the tour before opening its departures');

  await setStatus(tx, departure.id, 'open');
}).route({ summary: 'Put a draft or closed departure on sale; its tour must be published' });

/** Stops new sales; held seats can still be confirmed. */
export const closeDeparture = async (tx: Tx, id: string) => {
  const departure = await lockDeparture(tx, id);

  assertMove(departure, 'close');
  await setStatus(tx, departure.id, 'closed');

  return loadDeparture(tx, departure.id);
};

const close = writes(PERMISSIONS.departureManage)
  .route({ summary: 'Stop new sales on an open departure; held seats can still be confirmed' })
  .input(z.object({ id: Id }))
  .output(Departure)
  .handler(async ({ input, context: { tx } }) => closeDeparture(tx, input.id));

/**
 * The tour leaves: operations signed off readiness, and nothing blocks it now (a task or
 * passenger added since the sign-off counts). Unconfirmed bookings lose their holds;
 * confirmed ones are now in progress.
 */
const start = moveTo(PERMISSIONS.operationManage, 'start', async (tx, member, departure) => {
  if (!departure.readyAt) throw conflict('Mark the departure ready before it starts');

  await lockDepartureResources(tx, departure.id);

  const { blocking } = await readinessOf(tx, departure.id);

  if (blocking.length) throw conflict('Not ready: {{blocking}}', { blocking });

  const unconfirmed = await tx
    .select(bookingColumns)
    .from(bookings)
    .where(
      and(eq(bookings.departureId, departure.id), inArray(bookings.status, ['pending', 'on_hold'])),
    );

  await cancelBookings(tx, member, unconfirmed, {
    reason: 'Not confirmed before the departure started',
    refundPercent: 100,
  });
  await tx
    .update(bookings)
    .set({ status: 'in_progress' })
    .where(and(eq(bookings.departureId, departure.id), eq(bookings.status, 'confirmed')));
  await tx
    .update(holds)
    .set({ status: 'released' })
    .where(and(eq(holds.departureId, departure.id), eq(holds.status, 'active')));
  await setStatus(tx, departure.id, 'in_progress');
  await announce(tx, member, departure, 'tms.departure.started', {
    ...placeOf(departure),
    passengers: (await seatsOf(tx, departure.id)).confirmed,
  });
}).route({
  summary:
    'Start a ready departure: cancel unconfirmed bookings, release holds, and set confirmed bookings in progress',
});

/** The tour is back: its bookings are completed and actual costs can be recorded. */
const complete = moveTo(PERMISSIONS.operationManage, 'complete', async (tx, member, departure) => {
  await tx
    .update(bookings)
    .set({ status: 'completed' })
    .where(and(eq(bookings.departureId, departure.id), eq(bookings.status, 'in_progress')));
  await setStatus(tx, departure.id, 'completed');
  await closeDepartureFollowUps(tx, departure.id);
  await announce(tx, member, departure, 'tms.departure.completed', placeOf(departure));
}).route({ summary: 'Complete an in-progress departure and its in-progress bookings' });

export const CancelledDeparture = Departure.extend({ cancelledBookings: z.array(z.string()) });

/** Cancels the departure with every live booking and hold on it; refunds follow per booking. */
export const cancelDeparture = async (tx: Tx, member: PluginMember, id: string, reason: string) => {
  const departure = await lockDeparture(tx, id);

  assertMove(departure, 'cancel');

  const live = await tx
    .select(bookingColumns)
    .from(bookings)
    .where(
      and(
        eq(bookings.departureId, departure.id),
        inArray(bookings.status, ['pending', 'on_hold', 'confirmed']),
      ),
    );

  await cancelBookings(tx, member, live, {
    reason: `Departure cancelled: ${reason}`,
    refundPercent: 100,
  });
  await tx
    .update(holds)
    .set({ status: 'released' })
    .where(and(eq(holds.departureId, departure.id), eq(holds.status, 'active')));
  // Its assignments stay as history and free their resources.
  await tx
    .update(assignments)
    .set({ freedAt: new Date() })
    .where(and(eq(assignments.departureId, departure.id), isNull(assignments.freedAt)));
  await setStatus(tx, departure.id, 'cancelled', { cancelReason: reason });
  await closeDepartureFollowUps(tx, departure.id);
  await announce(
    tx,
    member,
    departure,
    'tms.departure.cancelled',
    { ...placeOf(departure), reason: reason, bookings: live.length },
    reason,
  );
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.departure.cancelled',
    targetType: 'departure',
    targetId: departure.id,
    targetLabel: departure.code,
    changes: {
      from: departure.status,
      reason: reason,
      bookings: live.map((booking) => booking.number),
    },
  });

  return {
    ...(await loadDeparture(tx, departure.id)),
    cancelledBookings: live.map((booking) => booking.id),
  };
};

const cancel = writes(PERMISSIONS.departureCancel)
  .route({
    summary:
      'Cancel a departure with every live booking at a full refund, release its holds and resources, and write audit',
  })
  .input(z.object({ id: Id, reason: Reason }))
  .output(CancelledDeparture)
  .handler(async ({ input, context: { tx, member } }) =>
    cancelDeparture(tx, member, input.id, input.reason),
  );

/** Only a draft with no bookings or holds. */
const remove = writes(PERMISSIONS.departureManage)
  .route({
    summary: 'Delete a draft departure that has no bookings or holds, with its custom properties',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const departure = await lockDeparture(tx, input.id);

    const [booking] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.departureId, departure.id))
      .limit(1);

    const [hold] = await tx
      .select({ id: holds.id })
      .from(holds)
      .where(eq(holds.departureId, departure.id))
      .limit(1);

    if (departure.status !== 'draft' || booking || hold) {
      throw conflict(
        'Only a draft departure without bookings can be deleted; cancel this one instead',
      );
    }

    const [commitment] = await tx
      .select({ id: supplierCommitments.id })
      .from(supplierCommitments)
      .where(eq(supplierCommitments.departureId, departure.id))
      .limit(1);

    if (commitment) throw conflict('Cancel the departure to keep its supplier commitment history.');

    await tx.delete(departures).where(eq(departures.id, departure.id));
    await dropProperties(tx, 'departure', [departure.id]);

    return { id: departure.id };
  });

export const departureLifecycle = { open, close, start, complete, cancel, remove };
