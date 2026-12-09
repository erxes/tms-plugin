import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { CANCELLATION_REQUEST_STATUSES, cancellationRequests } from '#/db/schema/requests.ts';
import { reads, writes } from '#/orpc.ts';
import { say } from '#/sentences.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { conflict, found, Id } from '../shared.ts';
import { cancelBooking, Cancelled } from './lifecycle.ts';
import { refundEstimate } from './refunds.ts';
import { lockBooking } from './model.ts';

// A traveller asks, from their account, to cancel their booking; the office decides. Asking
// cancels nothing and frees no seat: approving cancels the booking exactly as staff cancel one,
// working the refund out again then. One request waits per booking; a second ask answers it.

const { orgId, ...columns } = getTableColumns(cancellationRequests);

export const CancellationRequest = createSelectSchema(cancellationRequests).omit({ orgId: true });

/** The booking's cancel reason when the traveller gave none. */
const TRAVELLER_ASKED = 'At the traveller’s request';

/** Bookings a traveller may still ask to cancel, as the office may cancel them. */
export const REQUESTABLE = new Set(['pending', 'on_hold', 'confirmed']);

const pendingOf = async (tx: Tx, bookingId: string) =>
  (
    await tx
      .select(columns)
      .from(cancellationRequests)
      .where(
        and(
          eq(cancellationRequests.bookingId, bookingId),
          eq(cancellationRequests.status, 'pending'),
        ),
      )
  )[0];

/** The booking's newest request, waiting or decided; none when it was never asked. */
export const latestRequestOf = async (tx: Tx, bookingId: string) =>
  (
    await tx
      .select(columns)
      .from(cancellationRequests)
      .where(eq(cancellationRequests.bookingId, bookingId))
      .orderBy(desc(cancellationRequests.createdAt))
      .limit(1)
  )[0] ?? null;

/**
 * The traveller's request to cancel `bookingId`, with the policy's estimate now. Asking again while
 * one waits answers the one waiting; two asks at once make one (the booking's lock orders them).
 */
export const requestCancellation = async (
  tx: Tx,
  member: PluginMember,
  { bookingId, customerId, reason }: { bookingId: string; customerId: string; reason: string },
) => {
  const booking = await lockBooking(tx, bookingId);

  if (!REQUESTABLE.has(booking.status)) {
    throw conflict("A {{status}} booking can't be cancelled", { status: booking.status });
  }

  const waiting = await pendingOf(tx, bookingId);

  if (waiting) return waiting;

  const { startDate } = await lockDeparture(tx, booking.departureId);
  const estimate = await refundEstimate(tx, booking, startDate);

  const [made] = await tx
    .insert(cancellationRequests)
    .values({
      orgId: member.orgId,
      bookingId,
      customerId,
      reason,
      estimatedRefundPercent: estimate.percent,
      estimatedRefund: estimate.amount,
    })
    .returning(columns);

  const request = found(made, 'The request was not saved');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.booking.cancellation_requested',
    entityType: 'booking',
    entityId: bookingId,
    customerId: booking.customerId,
    payload: { bookingId, number: booking.number, reason, estimatedRefund: estimate.amount },
    summary: say('cancellationRequested', { number: booking.number }),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.booking.cancellation_requested',
    targetType: 'booking',
    targetId: bookingId,
    targetLabel: booking.number,
    changes: { reason },
  });

  return request;
};

/** The request, locked: one staff decision at a time, and only on one still waiting. */
const lockPending = async (tx: Tx, id: string) => {
  const [request] = await tx
    .select(columns)
    .from(cancellationRequests)
    .where(eq(cancellationRequests.id, id))
    .for('update');

  const row = found(request, 'No such cancellation request');

  if (row.status !== 'pending') {
    throw conflict('This request was already {{status}}', { status: row.status });
  }

  return row;
};

const list = reads(PERMISSIONS.bookingView)
  .route({
    summary: "List travellers' cancellation requests, newest first, of a booking or by status",
  })
  .input(
    z.object({
      bookingId: Id.optional(),
      status: z.enum(CANCELLATION_REQUEST_STATUSES).optional(),
    }),
  )
  .output(z.array(CancellationRequest.extend({ number: z.string() })))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select({ ...columns, number: bookings.number })
      .from(cancellationRequests)
      .innerJoin(bookings, eq(bookings.id, cancellationRequests.bookingId))
      .where(
        and(
          input.bookingId ? eq(cancellationRequests.bookingId, input.bookingId) : undefined,
          input.status ? eq(cancellationRequests.status, input.status) : undefined,
        ),
      )
      .orderBy(desc(cancellationRequests.createdAt))
      .limit(200),
  );

const approve = writes(PERMISSIONS.bookingCancel)
  .route({
    summary:
      "Approve a traveller's cancellation request: cancels the booking as staff do, with today's refund share, frees its seats, writes audit",
  })
  .input(z.object({ id: Id }))
  .output(Cancelled)
  .handler(async ({ input, context: { tx, member } }) => {
    const request = await lockPending(tx, input.id);
    const reason = request.reason || TRAVELLER_ASKED;

    // Cancelling answers the request (lifecycle.ts), with who decided and when.
    return cancelBooking(tx, member, request.bookingId, reason);
  });

const decline = writes(PERMISSIONS.bookingCancel)
  .route({
    summary:
      "Decline a traveller's cancellation request with a note: the booking stays as it is; writes audit",
  })
  .input(z.object({ id: Id, note: z.string().trim().min(1).max(500) }))
  .output(CancellationRequest)
  .handler(async ({ input, context: { tx, member } }) => {
    const request = await lockPending(tx, input.id);
    const booking = await lockBooking(tx, request.bookingId);

    const [decided] = await tx
      .update(cancellationRequests)
      .set({
        status: 'rejected',
        decidedBy: member.userId,
        decidedAt: new Date(),
        decisionNote: input.note,
      })
      .where(eq(cancellationRequests.id, request.id))
      .returning(columns);

    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.booking.cancellation_declined',
      entityType: 'booking',
      entityId: booking.id,
      customerId: booking.customerId,
      payload: { bookingId: booking.id, number: booking.number, note: input.note },
      summary: say('cancellationDeclined', { number: booking.number }),
      actorUserId: member.userId,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.booking.cancellation_declined',
      targetType: 'booking',
      targetId: booking.id,
      targetLabel: booking.number,
      changes: { note: input.note },
    });

    return found(decided, 'No such cancellation request');
  });

export const cancellationRequestProcedures = { list, approve, decline };
