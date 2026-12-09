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
import { switchTo } from '#/modules/bookings/close.ts';
import { portalOrigins } from '#/modules/distribution/portals.ts';
import { invoiceRouting, offeredGateways, PaymentGateways } from '#/modules/settings/payments.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { reachBooking } from './access.ts';
import { type Caller, readerOf } from './caller.ts';
import { callsCore, fetches, readsCore } from './orpc.ts';
import { PublicDetail, PublicPayment, TravellerDetail, travellerDetail } from './shown.ts';

const NO_MATCH = 'No booking with that number and email';

export const BookingNumber = z.string().trim().min(1).max(40);

/** A booking number as typed: numbers are stored upper case. */
export const numberIs = (number: string) =>
  inArray(bookings.number, [number, number.toUpperCase()]);

const findOne = fetches('bookings:read')
  .route({
    method: 'POST',
    path: '/bookings/find',
    summary:
      "A booking by its number and its contact's email, for the company's server to look up for a traveller",
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber, email: z.email().max(254) }))
  .output(TravellerDetail)
  .handler(async ({ input, context: { tx, member, channelId, caller } }) => {
    // A number and an email are no proof a booking is the caller's: a browser signs in, or opens
    // the booking with its guest key (docs/browser-booking-access.md).
    if (!caller.server) {
      throw new ORPCError('FORBIDDEN', {
        message: 'Look a booking up from your server, or sign the traveller in',
      });
    }

    const [row] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(numberIs(input.number), eq(bookings.channelId, channelId)));

    if (!row) throw new ORPCError('NOT_FOUND', { message: NO_MATCH });

    const detail = await travellerDetail(tx, member, row.id);

    if (detail.customerEmail.toLowerCase() !== input.email.toLowerCase()) {
      throw new ORPCError('NOT_FOUND', { message: NO_MATCH });
    }

    return detail;
  });

export const OnlinePayment = PublicPayment.extend(
  PaymentRequest.pick({ qrImage: true, shortUrl: true, links: true, expiresAt: true }).shape,
);

export const Part = z.enum(['balance', 'deposit']).default('balance');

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
  { gatewayId, returnUrl }: PayChoice = {},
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
        ...(returnUrl && { returnUrl }),
        dedupeKey: `${await attemptKey(member.orgId, booking, open.length, amount)}:${routing.gatewayId ?? 'default'}`,
      });
    }

    const [latest] = open;

    if (latest) return shownWith(latest.payment, latest.invoice);

    throw conflict(part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
      due: Math.max(due, 0),
    });
  });

/**
 * The payment account the traveller picked (`GET /payments/gateways`), and where a card page sends
 * them back once done: a page on one of the portal's web addresses.
 */
export const PayChoice = z.object({
  gatewayId: Id.optional(),
  returnUrl: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .optional(),
});

type PayChoice = z.infer<typeof PayChoice>;

/** The choice, once its `returnUrl` is on one of the caller's portal's web addresses. */
export const checkedChoice = async (caller: Caller, choice: PayChoice) => {
  if (!choice.returnUrl) return choice;

  const origins = await portalOrigins(caller.orgId, caller.portalId);

  if (!origins) throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Try again shortly' });

  if (!origins.includes(new URL(choice.returnUrl).origin.toLowerCase())) {
    throw new ORPCError('BAD_REQUEST', {
      message: "returnUrl must be on one of the portal's web addresses",
    });
  }

  return choice;
};

const pay = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments',
    summary:
      'Pay what is left, or the deposit, online; open invoices never add up to more than is due',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: Part, ...PayChoice.shape }))
  .output(OnlinePayment)
  .handler(async ({ input: { id, part, ...choice }, context }) => {
    await withOrg(context.member.orgId, (tx) => reachBooking(tx, context, id, 'pay'));

    return payPart(context.member, id, part, await checkedChoice(context.caller, choice));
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

/**
 * The booking as core's invoices now stand: asks core about each open one, so a payment its event
 * hasn't reported yet shows. Opening a payment link never marks anything paid; this does only
 * when core says the invoice is paid.
 */
const refresh = readsCore('bookings:read')
  .route({
    method: 'POST',
    path: '/bookings/{id}/payments/refresh',
    summary:
      "Ask core how the booking's open invoices stand, then answer the booking with its payments",
    tags: ['Payments'],
  })
  .input(z.object({ id: Id }))
  .output(PublicDetail)
  .handler(async ({ input, context }) => {
    const { member, caller } = context;

    await withOrg(member.orgId, (tx) => reachBooking(tx, context, input.id, 'read'));
    await pendingOf(member.orgId, input.id);

    return withOrg(member.orgId, (tx) => bookingDetail(tx, readerOf(caller, member), input.id));
  });

export const paymentRoutes = {
  bookings: { find: findOne, pay, refreshPayments: refresh },
  payments: { gateways },
};
