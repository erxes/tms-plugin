import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { bookings, paymentDues } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { addDays, dayIn } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { settingsOf, timezoneOf } from '../settings/settings.ts';
import { CANCELLABLE_STATUSES, cancelBooking } from './lifecycle.ts';

/**
 * Cancels the bookings whose payments due `cancelUnpaidAfterDays` ago or earlier are still not
 * paid, before their departure leaves, when the organisation turned that on. Returns how many.
 */
export const cancelOverdue = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const after = (await settingsOf(tx, orgId)).cancelUnpaidAfterDays;

    if (!after) return 0;

    const today = dayIn(await timezoneOf(tx));
    const cutoff = addDays(today, -after);

    const late = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .innerJoin(paymentDues, eq(paymentDues.bookingId, bookings.id))
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .where(
        and(
          inArray(bookings.status, CANCELLABLE_STATUSES),
          lte(paymentDues.dueDate, cutoff),
          gt(departures.startDate, today),
        ),
      )
      .groupBy(bookings.id)
      .having(sql`sum(${paymentDues.amount}) > ${bookings.paidAmount} - ${bookings.refundedAmount}`)
      .orderBy(bookings.id);

    await inOrder(late, ({ id }) =>
      cancelBooking(tx, { orgId, userId: null }, id, `Not paid ${after} days after it fell due`),
    );

    return late.length;
  });
