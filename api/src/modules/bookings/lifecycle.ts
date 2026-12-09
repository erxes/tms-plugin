import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { requireNoActiveRefund } from './refundAttempts.ts';
import { bookings, holds, passengers } from '#/db/schema/bookings.ts';
import { cancellationRequests } from '#/db/schema/requests.ts';
import { dayIn, daysBetween } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { writes } from '#/orpc.ts';
import { assertOnSale, assertSeats, lockDeparture } from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found, Id } from '../shared.ts';
import { isLive, loadHold, placeHold, releaseHold } from './holds.ts';
import { queueClosingAll } from './close.ts';
import { refundDue, refundPercent } from './refunds.ts';
import { assertStaffCanConfirm } from './staffConfirm.ts';
import {
  Booking,
  type BookingRow,
  bookingColumns,
  isOpen,
  lockBooking,
  passengersOf,
  reprice,
  seatsTakenBy,
} from './model.ts';
import { say } from '#/sentences.ts';

const saved = async (tx: Tx, id: string) =>
  found(
    (await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, id)))[0],
    'No such booking',
  );

export const confirmBooking = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  { fromChannel = false, requireHoldId }: { fromChannel?: boolean; requireHoldId?: string } = {},
) => {
  const booking = await lockBooking(tx, id);

  if (!isOpen(booking))
    throw conflict("A {{status}} booking can't be confirmed", { status: booking.status });

  const departure = await lockDeparture(tx, booking.departureId);
  const people = await passengersOf(tx, booking.id);
  const hold = booking.holdId ? await loadHold(tx, booking.holdId) : null;
  const live = hold && isLive(hold) ? hold : null;

  if (requireHoldId && live?.id !== requireHoldId) {
    throw conflict('That hold has expired, was released or belongs to another booking');
  }

  if (!['open', 'closed'].includes(departure.status)) {
    throw conflict('Departure {{code}} is {{status}}', {
      code: departure.code,
      status: departure.status,
    });
  }

  if (!fromChannel) await assertStaffCanConfirm(tx, member, booking, people);

  // Without live held seats this is a new sale, so the departure must still be selling.
  if (!live) assertOnSale(departure);

  const seats = seatsTakenBy(people);

  await assertSeats(tx, departure, seats, { holdId: live?.id });

  if (!live && booking.channelId) {
    await assertChannelSells(tx, booking.channelId, departure, seats);
  }

  if (live) await tx.update(holds).set({ status: 'confirmed' }).where(eq(holds.id, live.id));

  await tx
    .update(bookings)
    .set({ status: 'confirmed', confirmedAt: new Date() })
    .where(eq(bookings.id, booking.id));
  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.booking.confirmed',
    entityType: 'booking',
    entityId: booking.id,
    customerId: booking.customerId,
    payload: {
      bookingId: booking.id,
      number: booking.number,
      departureId: departure.id,
      passengers: people.length,
      total: booking.totalAmount,
      currency: booking.currency,
    },
    summary: say('bookingConfirmed', { number: booking.number }),
    actorUserId: member.userId,
  });

  return saved(tx, booking.id);
};

const confirm = writes(PERMISSIONS.bookingConfirm)
  .route({
    summary:
      'Confirm a pending or held booking, turning its hold into sold seats; settings may require the deposit and passenger details',
  })
  .input(z.object({ id: Id }))
  .output(Booking)
  .handler(async ({ input, context: { tx, member } }) => confirmBooking(tx, member, input.id));

/** Cancels bookings and gives their seats back. The departure's cancellation calls it too. */
/** Who cancels: a member, or no one when a job cancels on the organisation's settings. */
type Canceller = Pick<PluginMember, 'orgId'> & { userId: string | null };

export const cancelBookings = async (
  tx: Tx,
  member: Canceller,
  rows: BookingRow[],
  { reason, refundPercent: share }: { reason: string; refundPercent: number },
) => {
  if (!rows.length) return;

  const ids = rows.map((row) => row.id);

  await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(inArray(bookings.id, ids))
    .orderBy(bookings.id)
    .for('update');
  await requireNoActiveRefund(tx, ids);

  const holdIds = rows.flatMap((booking) => (booking.holdId ? [booking.holdId] : []));

  if (holdIds.length) {
    await tx
      .update(holds)
      .set({ status: 'released' })
      .where(and(inArray(holds.id, holdIds), eq(holds.status, 'active')));
  }

  await tx
    .update(bookings)
    .set({
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelReason: reason,
      refundPercent: share,
    })
    .where(inArray(bookings.id, ids));
  await queueClosingAll(tx, member.orgId, ids);
  // A traveller's waiting request is answered by the cancellation, however it came.
  await tx
    .update(cancellationRequests)
    .set({ status: 'approved', decidedBy: member.userId, decidedAt: new Date() })
    .where(
      and(
        inArray(
          cancellationRequests.bookingId,
          rows.map((booking) => booking.id),
        ),
        eq(cancellationRequests.status, 'pending'),
      ),
    );
  await inOrder(rows, async (booking) => {
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.booking.cancelled',
      entityType: 'booking',
      entityId: booking.id,
      customerId: booking.customerId,
      payload: {
        bookingId: booking.id,
        number: booking.number,
        departureId: booking.departureId,
        reason,
        paid: booking.paidAmount,
        refundPercent: share,
      },
      summary: say('bookingCancelled', { number: booking.number, reason }),
      actorUserId: member.userId,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.booking.cancelled',
      targetType: 'booking',
      targetId: booking.id,
      targetLabel: booking.number,
      changes: { from: booking.status, reason },
    });
  });
};

export const CANCELLABLE_STATUSES = ['pending', 'on_hold', 'confirmed'] as const;

const CANCELLABLE = new Set<string>(CANCELLABLE_STATUSES);

export const Reason = z.string().trim().min(1).max(500);

export const Cancelled = Booking.extend({ refundDue: z.int() });

export const cancelBooking = async (tx: Tx, member: Canceller, id: string, reason: string) => {
  const booking = await lockBooking(tx, id);

  if (!CANCELLABLE.has(booking.status))
    throw conflict("A {{status}} booking can't be cancelled", { status: booking.status });

  const departure = await lockDeparture(tx, booking.departureId);

  await cancelBookings(tx, member, [booking], {
    reason,
    refundPercent: refundPercent(
      booking.cancellationPolicy,
      daysBetween(dayIn(await timezoneOf(tx)), departure.startDate),
    ),
  });

  const after = await saved(tx, booking.id);

  return { ...after, refundDue: refundDue(after, departure.startDate) };
};

const cancel = writes(PERMISSIONS.bookingCancel)
  .route({
    summary:
      'Cancel a booking with a reason: frees its seats, closes open invoices, sets the policy refund share, writes audit',
  })
  .input(z.object({ id: Id, reason: Reason }))
  .output(Cancelled)
  .handler(async ({ input, context: { tx, member } }) =>
    cancelBooking(tx, member, input.id, input.reason),
  );

/** Moves a booking to another departure of the same tour, with its seats. */
const changeDeparture = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Move a booking and its seats to another on-sale departure of the same tour, repriced; writes audit',
  })
  .input(z.object({ id: Id, departureId: Id }))
  .output(Booking)
  .handler(async ({ input, context: { tx, member } }) => {
    const booking = await lockBooking(tx, input.id);

    if (!CANCELLABLE.has(booking.status))
      throw conflict("A {{status}} booking can't move", { status: booking.status });

    if (booking.departureId === input.departureId) return booking;

    // Lock both in id order, so two moves the other way round can't deadlock.
    const [first, second] = [booking.departureId, input.departureId].toSorted();
    const locked = [await lockDeparture(tx, first ?? ''), await lockDeparture(tx, second ?? '')];

    const target = found(
      locked.find((row) => row.id === input.departureId),
      'No such departure',
    );

    if (target.tourId !== booking.tourId)
      throw conflict('Move a booking only to a departure of the same tour');

    assertOnSale(target);

    const people = await passengersOf(tx, booking.id);
    const hold = booking.holdId ? await loadHold(tx, booking.holdId) : null;
    let holdId = booking.holdId;

    const confirmed = booking.status === 'confirmed';
    const seats = seatsTakenBy(people);

    if (confirmed) await assertSeats(tx, target, seats);

    if (booking.channelId) {
      await assertChannelSells(tx, booking.channelId, target, confirmed ? seats : 0);
    }

    if (!confirmed && hold && isLive(hold)) {
      await releaseHold(tx, member, hold.id);
      holdId = (
        await placeHold(tx, member, {
          departureId: target.id,
          seats,
          channelId: booking.channelId,
        })
      ).id;
    }

    await tx
      .update(bookings)
      .set({
        departureId: target.id,
        itineraryId: target.itineraryId,
        holdId,
        status: holdId && !confirmed ? 'on_hold' : booking.status,
      })
      .where(eq(bookings.id, booking.id));
    await tx
      .update(passengers)
      .set({ departureId: target.id })
      .where(eq(passengers.bookingId, booking.id));
    await reprice(tx, { ...booking, departureId: target.id }, target.startDate, { moved: true });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.booking.departure_changed',
      targetType: 'booking',
      targetId: booking.id,
      targetLabel: booking.number,
      changes: { from: booking.departureId, to: target.id },
    });
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.booking.moved',
      entityType: 'booking',
      entityId: booking.id,
      customerId: booking.customerId,
      payload: {
        bookingId: booking.id,
        number: booking.number,
        fromDepartureId: booking.departureId,
        toDepartureId: target.id,
      },
      summary: say('bookingMoved', {
        number: booking.number,
        departure: target.code,
        date: target.startDate,
      }),
      actorUserId: member.userId,
    });

    return saved(tx, booking.id);
  });

export const lifecycleProcedures = { confirm, cancel, changeDeparture };
