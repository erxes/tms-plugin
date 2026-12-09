import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { pendingOf } from '#/modules/bookings/payments.ts';
import { TransferDetails, transferPart } from './bankTransfer.ts';
import { base, mine } from './traveller.ts';
import { BookingNumber, Part } from './payments.ts';
import { LanguageQuery } from './localize.ts';
import { TravellerDetail, travellerDetail } from './shown.ts';

// The signed-in traveller's payment routes besides paying online (`/me/bookings/{number}/payments`):
// what a guest does with its key at `/bookings/{id}/…`, for their own bookings by number.

const changing = (context: { member: { canChange: () => boolean } }) => {
  if (!context.member.canChange()) {
    throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
  }
};

const transfer = base
  .route({
    method: 'POST',
    path: '/me/bookings/{number}/bank-transfer',
    summary:
      'Pay the deposit or the rest of one of their bookings by bank transfer: the account, the amount and the reference',
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber, part: Part }))
  .output(TransferDetails)
  .handler(async ({ input, context }) => {
    changing(context);

    const id = await withOrg(context.customer.orgId, (tx) => mine(tx, context, input.number));

    return transferPart(context.member, context.channelId, id, input.part, (tx) =>
      mine(tx, context, input.number),
    );
  });

/**
 * One of their bookings as core's invoices now stand: core is asked about each open invoice, so a
 * payment its event hasn't reported yet shows. Opening a payment link never marks anything paid.
 */
const refresh = base
  .route({
    method: 'POST',
    path: '/me/bookings/{number}/payments/refresh',
    summary:
      "Ask core how one of their bookings' open invoices stand, then answer the booking with its payments",
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber }).extend(LanguageQuery.shape))
  .output(TravellerDetail)
  .handler(async ({ input, context }) => {
    const id = await withOrg(context.customer.orgId, (tx) => mine(tx, context, input.number));

    await pendingOf(context.customer.orgId, id);

    return withOrg(context.customer.orgId, (tx) =>
      travellerDetail(tx, context.member, id, input.language),
    );
  });

export const mePaymentRoutes = { bankTransfer: transfer, refreshPayments: refresh };
