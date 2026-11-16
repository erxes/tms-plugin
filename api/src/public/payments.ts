import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { bookingDetail } from '#/modules/bookings/bookings.ts';
import {
  bookingToPay,
  dueOf,
  invoiceFor,
  PaymentRequest,
  syncInvoice,
} from '#/modules/bookings/payments.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { callsCore, fetches } from './orpc.ts';
import { ownBooking } from './bookings.ts';
import { PublicDetail, PublicPayment } from './shown.ts';

const NO_MATCH = 'No booking with that number and email';

const findOne = fetches('bookings:read')
  .route({
    method: 'POST',
    path: '/bookings/find',
    summary: "A booking by its number and its contact's email, for a traveller to look up",
    tags: ['Bookings'],
  })
  .input(z.object({ number: z.string().trim().min(1).max(40), email: z.email().max(254) }))
  .output(PublicDetail)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const [row] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.number, input.number), eq(bookings.channelId, channelId)));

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

const openInvoice = async (orgId: string, bookingId: string, amount: number) => {
  const [open] = await withOrg(orgId, (tx) =>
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
      .where(
        and(
          eq(payments.bookingId, bookingId),
          eq(payments.status, 'pending'),
          eq(payments.amount, amount),
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(1),
  );

  if (!open) return null;

  const invoice = await core.forOrg(orgId).payments.getInvoice({ id: open.invoiceId });

  if (invoice.status === 'pending' && Date.parse(invoice.expiresAt) > Date.now()) {
    return { ...open, ...invoice.payment };
  }

  await syncInvoice(orgId, invoice);

  return null;
};

const pay = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments',
    summary: 'Pay what is left, or the deposit, online; while an invoice is open, the same one',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: z.enum(['balance', 'deposit']).default('balance') }))
  .output(OnlinePayment)
  .handler(async ({ input, context: { member, channelId } }) => {
    await withOrg(member.orgId, (tx) => ownBooking(tx, channelId, input.id));

    const { booking, tour } = await bookingToPay(member.orgId, input.id);
    const due = dueOf(booking);
    const deposit = booking.depositAmount - booking.paidAmount + booking.refundedAmount;
    const amount = input.part === 'deposit' ? Math.min(deposit, due) : due;

    if (amount < 1) {
      throw conflict(input.part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
        due: Math.max(due, 0),
      });
    }

    const open = await openInvoice(member.orgId, booking.id, amount);

    if (open) return open;

    const [ended] = await withOrg(member.orgId, (tx) =>
      tx
        .select({ n: count() })
        .from(payments)
        .where(
          and(
            eq(payments.bookingId, booking.id),
            inArray(payments.status, ['expired', 'cancelled', 'failed']),
          ),
        ),
    );

    return invoiceFor(member, booking, tour, amount, {
      dedupeKey: `${booking.id}:${booking.paidAmount}:${ended?.n ?? 0}:${amount}`,
    });
  });

export const paymentRoutes = { bookings: { find: findOne, pay } };
