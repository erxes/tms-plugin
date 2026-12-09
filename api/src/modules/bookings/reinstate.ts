import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { conflict, found, Id } from '../shared.ts';
import { placeHold } from './holds.ts';
import { requireNoActiveRefund } from './refundAttempts.ts';
import {
  Booking,
  bookingColumns,
  lockBooking,
  passengersOf,
  reprice,
  seatsTakenBy,
} from './model.ts';
import { say } from '#/sentences.ts';

const reinstate = writes(PERMISSIONS.bookingCancel)
  .route({
    summary:
      'Reinstate a cancelled booking: hold its seats again, put it on hold and reprice it; writes audit',
  })
  .input(z.object({ id: Id }))
  .output(Booking)
  .handler(async ({ input, context: { tx, member } }) => {
    const booking = await lockBooking(tx, input.id);

    if (booking.status !== 'cancelled') {
      throw conflict("A {{status}} booking can't be reinstated", { status: booking.status });
    }

    await requireNoActiveRefund(tx, [booking.id]);

    const departure = await lockDeparture(tx, booking.departureId);
    const people = await passengersOf(tx, booking.id);

    const hold = await placeHold(tx, member, {
      departureId: departure.id,
      seats: seatsTakenBy(people),
      channelId: booking.channelId,
    });

    await tx
      .update(bookings)
      .set({
        status: 'on_hold',
        holdId: hold.id,
        confirmedAt: null,
        cancelledAt: null,
        cancelReason: null,
        refundPercent: null,
      })
      .where(eq(bookings.id, booking.id));
    await reprice(tx, { ...booking, status: 'on_hold' }, departure.startDate);
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.booking.reinstated',
      entityType: 'booking',
      entityId: booking.id,
      customerId: booking.customerId,
      payload: {
        bookingId: booking.id,
        number: booking.number,
        departureId: departure.id,
        channelId: booking.channelId,
        passengers: people.length,
      },
      summary: say('bookingReinstated', { number: booking.number }),
      actorUserId: member.userId,
    });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.booking.reinstated',
      targetType: 'booking',
      targetId: booking.id,
      targetLabel: booking.number,
      changes: { reason: booking.cancelReason },
    });

    return found(
      (await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, booking.id)))[0],
      'No such booking',
    );
  });

export const reinstateProcedures = { reinstate };
