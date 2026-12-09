import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import {
  CancellationRequest,
  latestRequestOf,
  REQUESTABLE,
  requestCancellation,
} from '#/modules/bookings/cancellationRequests.ts';
import { bookingColumns } from '#/modules/bookings/model.ts';
import { refundEstimate } from '#/modules/bookings/refunds.ts';
import { found } from '#/modules/shared.ts';
import { BookingNumber } from './payments.ts';
import { base, mine } from './traveller.ts';

// The signed-in traveller asks the office to cancel one of their bookings. Asking cancels
// nothing: the office approves (and the booking is cancelled as staff cancel one) or declines.

/** What the traveller sees of a request: no one in the office, nothing the office keeps. */
const Request = CancellationRequest.pick({
  status: true,
  reason: true,
  estimatedRefund: true,
  estimatedRefundPercent: true,
  decisionNote: true,
  createdAt: true,
  decidedAt: true,
});

const Tier = z.object({ daysBefore: z.int(), refundPercent: z.int() });

const Cancellation = z.object({
  currency: z.string(),
  /** The refund rules the booking was sold with, most days ahead first. */
  policy: z.array(Tier),
  /** Whether the booking may still be asked to cancel: not cancelled, not under way or over. */
  requestable: z.boolean(),
  /** What cancelling today would refund by the policy; the office works it out again. */
  estimate: z.object({ percent: z.int(), amount: z.int() }).nullable(),
  request: Request.nullable(),
});

const stateOf = async (tx: Parameters<typeof mine>[0], id: string) => {
  const [row] = await tx
    .select({ booking: bookingColumns, startDate: departures.startDate })
    .from(bookings)
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(eq(bookings.id, id));

  const { booking, startDate } = found(row, 'No such booking');
  const requestable = REQUESTABLE.has(booking.status);
  const request = await latestRequestOf(tx, id);

  return {
    currency: booking.currency,
    policy: booking.cancellationPolicy.toSorted((a, b) => b.daysBefore - a.daysBefore),
    requestable,
    estimate: requestable ? await refundEstimate(tx, booking, startDate) : null,
    request,
  };
};

const show = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}/cancellation',
    summary:
      "One of their bookings' cancellation: its policy, what cancelling today would refund, and their request",
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber }))
  .output(Cancellation)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, async (tx) =>
      stateOf(tx, await mine(tx, context, input.number)),
    ),
  );

const ask = base
  .route({
    method: 'POST',
    path: '/me/bookings/{number}/cancellation',
    summary:
      'Ask the company to cancel one of their bookings, with an optional reason; asking again answers the request waiting',
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber, reason: z.string().trim().max(500).default('') }))
  .output(Cancellation)
  .handler(({ input, context }) => {
    if (!context.member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    return withOrg(context.customer.orgId, async (tx) => {
      const id = await mine(tx, context, input.number);

      await requestCancellation(tx, context.member, {
        bookingId: id,
        customerId: context.customer.customerId,
        reason: input.reason,
      });

      return stateOf(tx, id);
    });
  });

export const meCancellationRoutes = { cancellation: show, requestCancellation: ask };
