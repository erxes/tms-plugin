import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { bookingDetail } from '#/modules/bookings/bookings.ts';
import {
  attemptKey,
  dueOf,
  invoiceFor,
  loadToPay,
  PaymentRequest,
  pendingOf,
  shownWith,
} from '#/modules/bookings/payments.ts';
import { whilePaying } from '#/modules/bookings/claim.ts';
import { closeInvoice } from '#/modules/bookings/close.ts';
import { invoiceRouting, offeredGateways, PaymentGateways } from '#/modules/settings/payments.ts';
import { inOrder } from '#/lib/sequence.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { ownBooking } from './bookings.ts';
import { callsCore, fetches, readsCore } from './orpc.ts';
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

/**
 * Cancels the booking's open invoices on other payment accounts, or every open one for `null` (a
 * bank transfer): the traveller pays another way.
 */
export const switchTo = async (orgId: string, bookingId: string, gatewayId: string | null) => {
  const open = await pendingOf(orgId, bookingId);

  await inOrder(
    open.filter(({ invoice }) => invoice.gatewayId !== gatewayId),
    async ({ invoice }) => closeInvoice(orgId, invoice.id),
  );
};

/** What is left of the deposit (capped at what is due), or all that is due. */
export const partDue = (
  { booking, deposit }: { booking: Parameters<typeof dueOf>[0]; deposit: number },
  part: z.infer<typeof Part>,
) => {
  const due = dueOf(booking);
  const left = deposit - booking.paidAmount + booking.refundedAmount;

  return { due, wanted: part === 'deposit' ? Math.min(left, due) : due };
};

/**
 * An online invoice for the deposit or the rest; open invoices never add up to more than is due.
 * `gatewayId` is the payment account the traveller picked, one the booking offers; picking one
 * cancels the open invoices on the others. Else the seller's first account.
 */
export const payPart = (
  member: PluginMember,
  bookingId: string,
  part: z.infer<typeof Part>,
  gatewayId?: string,
) =>
  whilePaying(member.orgId, bookingId, async () => {
    const channelId = await withOrg(member.orgId, async (tx) => {
      const { booking } = await loadToPay(tx, bookingId);

      return booking.channelId;
    });

    const routing = await invoiceRouting(member.orgId, channelId, gatewayId);

    if (gatewayId) await switchTo(member.orgId, bookingId, gatewayId);

    const open = await pendingOf(member.orgId, bookingId);
    const toPay = await withOrg(member.orgId, (tx) => loadToPay(tx, bookingId));
    const { booking, tour } = toPay;
    const { due, wanted } = partDue(toPay, part);
    const same = open.find(({ payment }) => payment.amount === wanted);

    if (same) return shownWith(same.payment, same.invoice);

    const openTotal = open.reduce((sum, { payment }) => sum + payment.amount, 0);
    const amount = Math.min(wanted, due - openTotal);

    if (amount >= 1) {
      return invoiceFor(member, booking, tour, amount, {
        ...routing,
        dedupeKey: `${await attemptKey(member.orgId, booking, open.length, amount)}:${routing.gatewayId ?? 'default'}`,
      });
    }

    const [latest] = open;

    if (latest) return shownWith(latest.payment, latest.invoice);

    throw conflict(part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
      due: Math.max(due, 0),
    });
  });

/** The payment account the traveller picked (`GET /payments/gateways`). */
export const GatewayChoice = z.object({ gatewayId: Id.optional() });

const pay = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments',
    summary:
      'Pay what is left, or the deposit, online; open invoices never add up to more than is due',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: Part, ...GatewayChoice.shape }))
  .output(OnlinePayment)
  .handler(async ({ input, context: { member, channelId } }) => {
    await withOrg(member.orgId, (tx) => ownBooking(tx, channelId, input.id));

    return payPart(member, input.id, input.part, input.gatewayId);
  });

const gateways = readsCore('bookings:write')
  .route({
    method: 'GET',
    path: '/payments/gateways',
    summary:
      "The payment accounts this channel's travellers pay through, in the order to show them; `gatewayId` when paying picks one",
    tags: ['Payments'],
  })
  .output(PaymentGateways)
  .handler(async ({ context: { member, channelId } }) => offeredGateways(member.orgId, channelId));

export const paymentRoutes = { bookings: { find: findOne, pay }, payments: { gateways } };
