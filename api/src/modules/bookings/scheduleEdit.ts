import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { recordAudit } from '#/db/outbox.ts';
import { PAYMENT_DUE_KINDS } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { writes } from '#/orpc.ts';
import { conflict, Day, found, Id, Money } from '../shared.ts';
import { lockBooking } from './model.ts';
import { duesOf, PaymentDue, replaceDues, scheduleOf } from './schedule.ts';

const Row = z.object({
  kind: z.enum(PAYMENT_DUE_KINDS),
  dueDate: Day,
  amount: Money.min(1),
});

const ScheduleInput = z
  .object({ id: Id, rows: z.array(Row).min(1).max(30) })
  .refine(
    ({ rows }) => rows.every((row, index) => (rows[index - 1]?.dueDate ?? '') < row.dueDate),
    {
      message: 'Each payment falls due after the one before it',
      path: ['rows'],
    },
  )
  .refine(
    ({ rows }) =>
      rows.at(-1)?.kind === 'balance' && rows.slice(0, -1).every((row) => row.kind !== 'balance'),
    {
      message: 'The last payment, and only it, is the balance',
      path: ['rows'],
    },
  )
  .refine(({ rows }) => rows.slice(1).every((row) => row.kind !== 'deposit'), {
    message: 'Only the first payment can be the deposit',
    path: ['rows'],
  });

const setSchedule = writes(PERMISSIONS.paymentManage)
  .route({
    summary:
      "Replace a booking's payment schedule: dates rising, the last on or before departure, amounts (minor units) summing to the total; writes audit",
  })
  .input(ScheduleInput)
  .output(z.array(PaymentDue))
  .handler(async ({ input, context: { tx, member } }) => {
    const booking = await lockBooking(tx, input.id);

    if (booking.status === 'cancelled' || booking.status === 'completed') {
      throw conflict('A cancelled or completed booking keeps its schedule');
    }

    const [departure] = await tx
      .select({ startDate: departures.startDate })
      .from(departures)
      .where(eq(departures.id, booking.departureId));

    const startDate = found(departure, 'No such departure').startDate;

    if (input.rows.some((row) => row.dueDate > startDate)) {
      throw conflict('Every payment falls due by the departure on {{date}}', { date: startDate });
    }

    const sum = input.rows.reduce((total, row) => total + row.amount, 0);

    if (sum !== booking.totalAmount) {
      throw conflict(
        'The payments add up to {{sum}}, not the booking total {{total}}',
        { sum, total: booking.totalAmount },
        { sum, total: booking.totalAmount },
      );
    }

    const before = await duesOf(tx, booking.id);

    await replaceDues(tx, member.orgId, booking.id, input.rows);
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.booking.schedule_changed',
      targetType: 'booking',
      targetId: booking.id,
      targetLabel: booking.number,
      changes: { before, after: input.rows },
    });

    return scheduleOf(tx, booking);
  });

export const scheduleProcedures = { setSchedule };
