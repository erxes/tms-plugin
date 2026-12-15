import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { bookings, PAYMENT_STATUSES, payments } from '#/db/schema/bookings.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { refundAttempts } from '#/db/schema/refunds.ts';
import { reads } from '#/orpc.ts';
import { Direction, Page, pageOf, searchSql, Short, sortedKeyset } from '../shared.ts';
import { bookedTourName } from '../tours/revisions.ts';
import { bookerName } from './bookings.ts';
import { Payment, paymentColumns } from './model.ts';

export const PAYMENT_SORTABLE = ['createdAt', 'amount', 'paidAmount', 'refundedAmount'] as const;

const SORTS = {
  createdAt: payments.createdAt,
  amount: payments.amount,
  paidAmount: payments.paidAmount,
  refundedAmount: payments.refundedAmount,
};

const REFUND_STATUSES = refundAttempts.status.enumValues;

/** The payment's latest refund attempt: whether core took it, refused it or has not said. */
const refundStatus = sql<
  (typeof REFUND_STATUSES)[number] | null
>`(select ${refundAttempts.status} from ${refundAttempts} where ${refundAttempts.paymentId} = ${payments.id} order by ${refundAttempts.createdAt} desc limit 1)`;

const Listed = Payment.extend({
  bookingNumber: z.string(),
  currency: z.string(),
  customerName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
  tourName: z.string(),
  refundStatus: z.enum(REFUND_STATUSES).nullable(),
});

/**
 * Every booking's invoices in one list, newest first, with what was paid and refunded on each and
 * how its latest refund went. Amounts are in the booking's currency.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's booking invoices with their booking, traveller, paid and refunded amounts and latest refund, newest first, by status or searched",
  })
  .input(
    Page.extend({
      status: z.enum(PAYMENT_STATUSES).optional(),
      search: Short.optional(),
      sort: z.object({ by: z.enum(PAYMENT_SORTABLE), direction: Direction }).optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const page = sortedKeyset(
      payments,
      payments.id,
      SORTS,
      input.sort,
      { keys: [payments.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select({
        ...paymentColumns,
        bookingNumber: bookings.number,
        currency: bookings.currency,
        customerName: bookerName,
        departureCode: departures.code,
        startDate: departures.startDate,
        tourName: bookedTourName,
        refundStatus,
      })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .innerJoin(tours, eq(tours.id, bookings.tourId))
      .leftJoin(customers, eq(customers.customerId, bookings.customerId))
      .where(
        and(
          input.status ? eq(payments.status, input.status) : undefined,
          searchSql(
            input.search,
            bookings.number,
            bookerName,
            customers.phone,
            customers.email,
            departures.code,
            payments.invoiceId,
          ),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

export const paymentList = { listAll };
