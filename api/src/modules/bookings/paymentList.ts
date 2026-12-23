import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, desc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { refundAttempts } from '#/db/schema/refunds.ts';
import { reads } from '#/orpc.ts';
import { db, type Tx } from '#/db/client.ts';
import { found, Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';
import { soldAs } from './soldAs.ts';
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
const latestRefund = db
  .selectDistinctOn([refundAttempts.paymentId], {
    paymentId: refundAttempts.paymentId,
    status: refundAttempts.status,
  })
  .from(refundAttempts)
  .orderBy(refundAttempts.paymentId, desc(refundAttempts.createdAt), desc(refundAttempts.id))
  .as('latest_refund');

const Listed = Payment.extend({
  bookingNumber: z.string(),
  currency: z.string(),
  customerName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
  tourName: z.string(),
  refundStatus: z.enum(REFUND_STATUSES).nullable(),
});

export const PAYMENT_FILTER = {
  'subject.status': { type: 'select', expr: payments.status },
  'subject.bookingNumber': { type: 'text', expr: bookings.number },
  'subject.customerName': { type: 'text', expr: bookerName },
  'subject.departureCode': { type: 'text', expr: departures.code },
  'subject.amount': { type: 'number', expr: payments.amount },
  'subject.paidAmount': { type: 'number', expr: payments.paidAmount },
  'subject.refundedAmount': { type: 'number', expr: payments.refundedAmount },
  'subject.createdAt': { type: 'date', expr: payments.createdAt },
} satisfies FilterFields;

/** Invoices with their booking, traveller, departure and latest refund, where `where` says. */
const paymentsWhere = (tx: Tx, where: SQL | undefined) =>
  tx
    .select({
      ...paymentColumns,
      bookingNumber: bookings.number,
      currency: bookings.currency,
      customerName: bookerName,
      departureCode: departures.code,
      startDate: departures.startDate,
      tourName: soldAs.name,
      refundStatus: latestRefund.status,
    })
    .from(payments)
    .leftJoin(latestRefund, eq(latestRefund.paymentId, payments.id))
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .innerJoin(tours, eq(tours.id, bookings.tourId))
    .leftJoin(soldAs.revisions, soldAs.match)
    .leftJoin(customers, eq(customers.customerId, bookings.customerId))
    .where(where);

/**
 * Every booking's invoices in one list, newest first, with what was paid and refunded on each and
 * how its latest refund went. Amounts are in the booking's currency.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's booking invoices with their booking, traveller, paid and refunded amounts and latest refund, newest first, searched, filtered and sorted",
  })
  .input(Page.extend({ ...listQuery(PAYMENT_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      payments,
      payments.id,
      SORTS,
      input.sort,
      { keys: [payments.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await paymentsWhere(
      tx,
      and(
        input.channelId ? eq(bookings.channelId, input.channelId) : undefined,
        compileFilter(PAYMENT_FILTER, input.filter, { me: member.userId }),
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

const get = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      'Get one booking invoice with its booking, traveller, paid and refunded amounts and latest refund',
  })
  .input(z.object({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found((await paymentsWhere(tx, eq(payments.id, input.id)))[0], 'No such payment'),
  );

export const paymentList = { listAll, get };
