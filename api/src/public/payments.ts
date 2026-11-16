import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, count, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { bookingDetail } from '#/modules/bookings/bookings.ts';
import {
  dueOf,
  invoiceFor,
  loadToPay,
  PaymentRequest,
  pendingOf,
  shownWith,
} from '#/modules/bookings/payments.ts';
import { whilePaying } from '#/modules/bookings/claim.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { ownBooking } from './bookings.ts';
import { callsCore, fetches } from './orpc.ts';
import { PublicPayment, TravellerDetail } from './shown.ts';

const NO_MATCH = 'No booking with that number and email';

export const BookingNumber = z.string().trim().min(1).max(40);

/** A booking number as typed: numbers are stored upper case. */
export const numberIs = (number: string) =>
  inArray(bookings.number, [number, number.toUpperCase()]);

const findOne = fetches('bookings:read')
  .route({
    method: 'POST',
    path: '/bookings/find',
    summary: "A booking by its number and its contact's email, for a traveller to look up",
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber, email: z.email().max(254) }))
  .output(TravellerDetail)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const [row] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(numberIs(input.number), eq(bookings.channelId, channelId)));

    if (!row) throw new ORPCError('NOT_FOUND', { message: NO_MATCH });

    const detail = await bookingDetail(tx, member, row.id);

    if (detail.customerEmail.toLowerCase() !== input.email.toLowerCase()) {
      throw new ORPCError('NOT_FOUND', { message: NO_MATCH });
    }

    return detail;
  });

export const OnlinePayment = PublicPayment.extend(
  PaymentRequest.pick({ qrImage: true, shortUrl: true, links: true, expiresAt: true }).shape,
);

export const Part = z.enum(['balance', 'deposit']).default('balance');

const ENDED = ['expired', 'cancelled', 'failed'] as const;

const endedOf = async (orgId: string, bookingId: string) => {
  const [ended] = await withOrg(orgId, (tx) =>
    tx
      .select({ n: count() })
      .from(payments)
      .where(and(eq(payments.bookingId, bookingId), inArray(payments.status, [...ENDED]))),
  );

  return ended?.n ?? 0;
};

/** An online invoice for the deposit or the rest; open invoices never add up to more than is due. */
export const payPart = (member: PluginMember, bookingId: string, part: z.infer<typeof Part>) =>
  whilePaying(member.orgId, bookingId, async () => {
    const open = await pendingOf(member.orgId, bookingId);
    const { booking, tour } = await withOrg(member.orgId, (tx) => loadToPay(tx, bookingId));
    const due = dueOf(booking);
    const deposit = booking.depositAmount - booking.paidAmount + booking.refundedAmount;
    const wanted = part === 'deposit' ? Math.min(deposit, due) : due;
    const same = open.find(({ payment }) => payment.amount === wanted);

    if (same) return shownWith(same.payment, same.invoice);

    const openTotal = open.reduce((sum, { payment }) => sum + payment.amount, 0);
    const amount = Math.min(wanted, due - openTotal);

    if (amount >= 1) {
      const ended = await endedOf(member.orgId, booking.id);

      return invoiceFor(member, booking, tour, amount, {
        dedupeKey: `${booking.id}:${booking.paidAmount}:${booking.refundedAmount}:${ended}:${open.length}:${amount}`,
      });
    }

    const [latest] = open;

    if (latest) return shownWith(latest.payment, latest.invoice);

    throw conflict(part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
      due: Math.max(due, 0),
    });
  });

const pay = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments',
    summary:
      'Pay what is left, or the deposit, online; open invoices never add up to more than is due',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: Part }))
  .output(OnlinePayment)
  .handler(async ({ input, context: { member, channelId } }) => {
    await withOrg(member.orgId, (tx) => ownBooking(tx, channelId, input.id));

    return payPart(member, input.id, input.part);
  });

export const paymentRoutes = { bookings: { find: findOne, pay } };
