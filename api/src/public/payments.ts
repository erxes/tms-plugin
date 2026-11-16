import type { Invoice } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { bookingDetail } from '#/modules/bookings/bookings.ts';
import { Passenger } from '#/modules/bookings/model.ts';
import {
  dueOf,
  invoiceFor,
  loadToPay,
  PaymentRequest,
  syncInvoiceIn,
} from '#/modules/bookings/payments.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { ownBooking } from './bookings.ts';
import { callsCore, fetches } from './orpc.ts';
import { PublicDetail, PublicPayment } from './shown.ts';

const NO_MATCH = 'No booking with that number and email';

const Found = PublicDetail.extend({
  passengers: z.array(
    Passenger.pick({ id: true, firstName: true, lastName: true, passengerType: true }),
  ),
});

const findOne = fetches('bookings:read')
  .route({
    method: 'POST',
    path: '/bookings/find',
    summary: "A booking by its number and its contact's email, for a traveller to look up",
    tags: ['Bookings'],
  })
  .input(z.object({ number: z.string().trim().min(1).max(40), email: z.email().max(254) }))
  .output(Found)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const [row] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          sql`lower(${bookings.number}) = lower(${input.number})`,
          eq(bookings.channelId, channelId),
        ),
      );

    if (!row) throw new ORPCError('NOT_FOUND', { message: NO_MATCH });

    const detail = await bookingDetail(tx, member, row.id);

    if (detail.customerEmail.toLowerCase() !== input.email.toLowerCase()) {
      throw new ORPCError('NOT_FOUND', { message: NO_MATCH });
    }

    return detail;
  });

const OnlinePayment = PublicPayment.extend(
  PaymentRequest.pick({ qrImage: true, shortUrl: true, links: true }).shape,
);

const SPARE_MS = 5 * 60_000;

const ENDED = ['expired', 'cancelled', 'failed'] as const;

const pendingOf = (tx: Tx, bookingId: string) =>
  tx
    .select({
      id: payments.id,
      amount: payments.amount,
      paidAmount: payments.paidAmount,
      refundedAmount: payments.refundedAmount,
      status: payments.status,
      createdAt: payments.createdAt,
      invoiceId: payments.invoiceId,
    })
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), eq(payments.status, 'pending')));

const pay = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments',
    summary:
      'Pay what is left, or the deposit, online; one invoice is open at a time, and asking again returns it',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: z.enum(['balance', 'deposit']).default('balance') }))
  .output(OnlinePayment)
  .handler(async ({ input, context: { member, channelId } }) => {
    const answer = await withOrg(member.orgId, async (tx) => {
      await ownBooking(tx, channelId, input.id);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tms-pay:${input.id}`}))`);

      const invoices = core.forOrg(member.orgId).payments;
      const settle = async (invoice: Invoice) => syncInvoiceIn(tx, member.orgId, invoice, null);

      const fresh = await Promise.all(
        (await pendingOf(tx, input.id)).map(async (payment) => ({
          payment,
          invoice: await invoices.getInvoice({ id: payment.invoiceId }),
        })),
      );

      await Promise.all(fresh.map(({ invoice }) => settle(invoice)));

      const open = fresh.filter(({ invoice }) => invoice.status === 'pending');

      const { booking, tour } = await loadToPay(tx, input.id);
      const due = dueOf(booking);
      const deposit = booking.depositAmount - booking.paidAmount + booking.refundedAmount;
      const amount = input.part === 'deposit' ? Math.min(deposit, due) : due;

      const kept = open.find(
        ({ payment, invoice }) =>
          payment.amount === amount && Date.parse(invoice.expiresAt) > Date.now() + SPARE_MS,
      );

      await Promise.all(
        open
          .filter((entry) => entry !== kept)
          .map(async ({ invoice }) => settle(await invoices.cancelInvoice({ id: invoice.id }))),
      );

      if (amount < 1) return { refused: Math.max(due, 0) };

      if (kept) return { ...kept.payment, ...kept.invoice.payment };

      const [ended] = await tx
        .select({ n: count() })
        .from(payments)
        .where(and(eq(payments.bookingId, booking.id), inArray(payments.status, [...ENDED])));

      return invoiceFor(tx, member, booking, tour, amount, {
        dedupeKey: `${booking.id}:${booking.paidAmount}:${ended?.n ?? 0}:${amount}`,
      });
    });

    if ('refused' in answer) {
      throw conflict(input.part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
        due: answer.refused,
      });
    }

    return answer;
  });

export const paymentRoutes = { bookings: { find: findOne, pay } };
