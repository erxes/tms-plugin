import { createHash } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/client';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { payments } from '#/db/schema/bookings.ts';
import { logger } from '#/logger.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { conflict, Money } from '../shared.ts';
import { whilePaying } from './claim.ts';
import { lockBooking } from './model.ts';
import { syncInvoice } from './payments.ts';
import {
  type SelectedPayment,
  RefundSelection,
  checkedInvoice,
  loadBalances,
  loadPayment,
  quoteOf,
} from './refundBalances.ts';
import {
  type RefundAttempt,
  activeRefund,
  attemptByKey,
  finishRefund,
  matchesRefund,
  noteAttempt,
  refundReference,
  refundUnconfirmed,
  reserveRefund,
} from './refundAttempts.ts';

const Payment = createSelectSchema(payments).omit({ orgId: true });

const permissions = [PERMISSIONS.paymentManage, PERMISSIONS.bookingManage] as const;

const refundQuote = readsCore(...permissions)
  .route({ summary: 'Read the cancellation refund limit and selected Core invoice balance' })
  .input(RefundSelection)
  .output(
    z.object({
      currency: z.string(),
      totalPaid: z.int(),
      authorized: z.int().nullable(),
      refunded: z.int(),
      remaining: z.int().nullable(),
      paymentRefundable: z.int(),
      maximum: z.int(),
      gateway: z.enum(['none', 'full', 'partial']),
      requiresExternalSettlement: z.boolean(),
      activeStatus: z.enum(['pending', 'uncertain', 'succeeded', 'rejected']).nullable(),
    }),
  )
  .handler(async ({ input, context: { member } }) => {
    const payment = await withOrg(member.orgId, (tx) => loadPayment(tx, input));
    const balances = await loadBalances(member, payment);
    const activeAttempt = await withOrg(member.orgId, (tx) => activeRefund(tx, payment.bookingId));

    return quoteOf(balances, activeAttempt);
  });

const Request = RefundSelection.extend({
  amount: Money.min(1).optional(),
  reason: z.string().trim().min(1).max(255),
  manual: z.boolean().default(false),
  requestId: z.uuid().optional(),
  cancellation: z.boolean().optional(),
});

type RefundRequest = z.infer<typeof Request>;

const amountOf = (input: RefundRequest, quote: ReturnType<typeof quoteOf>) => {
  if (input.cancellation !== undefined && input.cancellation !== (quote.authorized !== null)) {
    throw conflict('The booking cancellation state changed. Review the refund again.');
  }

  const amount = input.amount ?? quote.maximum;

  if (amount < 1 || amount > quote.maximum) {
    throw conflict('Up to {{due}} can be refunded on this payment.', {
      due: quote.maximum,
      currency: quote.currency,
    });
  }

  if (!input.manual && quote.requiresExternalSettlement) {
    throw conflict(
      'This provider can leave refunds pending. Record an external refund only after confirming settlement.',
    );
  }

  if (
    !input.manual &&
    (quote.gateway === 'none' || (quote.gateway === 'full' && amount !== quote.paymentRefundable))
  ) {
    throw conflict(
      'The payment provider cannot refund that amount. Record an external refund only after the money has been returned.',
    );
  }

  return amount;
};

const recover = async (member: PluginMember, attempt: RefundAttempt, payment: SelectedPayment) => {
  const client = core.forOrg(member.orgId).payments;
  const { data } = await client.refunds({ id: payment.invoiceId });
  const row = data.find((candidate) => matchesRefund(candidate, payment.invoiceId, attempt));

  if (row?.status !== 'succeeded') return null;

  return finishRefund(
    member,
    attempt,
    checkedInvoice(await client.getInvoice({ id: payment.invoiceId }), payment),
  );
};

const dispatch = async (
  member: PluginMember,
  payment: SelectedPayment,
  attempt: RefundAttempt,
  input: RefundRequest,
  currency: string,
) => {
  const client = core.forOrg(member.orgId).payments;

  const result = await client
    .refund({
      id: payment.invoiceId,
      amount: attempt.amount,
      manual: attempt.manual,
      reason: (refundReference(attempt) + input.reason).slice(0, 255).toWellFormed(),
      dedupeKey: attempt.id,
    })
    .catch(async (error: unknown) => {
      if (
        error instanceof ORPCError &&
        (error.code === 'NOT_REFUNDABLE' || error.code === 'PARTIAL_NOT_SUPPORTED')
      ) {
        await withOrg(member.orgId, (tx) => noteAttempt(tx, member, attempt, 'rejected'));

        throw conflict(
          'Core refused the refund. Refresh the payment balance and review the refund again.',
        );
      }

      logger.warn(
        { orgId: member.orgId, attemptId: attempt.id },
        'Core refund outcome unconfirmed',
      );

      return null;
    });

  if (
    !result ||
    result.refund.status !== 'succeeded' ||
    !matchesRefund(result.refund, payment.invoiceId, attempt)
  ) {
    await withOrg(member.orgId, (tx) => noteAttempt(tx, member, attempt, 'uncertain'));

    throw refundUnconfirmed();
  }

  return finishRefund(member, attempt, checkedInvoice(result.invoice, payment, currency));
};

const refund = callsCore(...permissions)
  .route({
    summary:
      'Refund a payment up to its invoice balance and the remaining cancellation entitlement',
  })
  .input(Request)
  .output(Payment)
  .handler(async ({ input, context: { member } }) => {
    const payment = await withOrg(member.orgId, (tx) => loadPayment(tx, input));

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([payment.id, input.amount, input.reason, input.manual, input.cancellation]),
      )
      .digest('hex');

    const requestKey = input.requestId ?? fingerprint;

    return whilePaying(member.orgId, payment.bookingId, async () => {
      const previous = await withOrg(member.orgId, (tx) => attemptByKey(tx, requestKey));

      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw conflict('This refund request was already used with different details.');

        if (previous.status === 'rejected')
          throw conflict(
            'Core refused the refund. Refresh the payment balance and review the refund again.',
          );

        const settled = await recover(member, previous, payment);

        if (!settled) throw refundUnconfirmed();

        return settled;
      }

      const snapshot = await loadBalances(member, payment);

      // A delayed Core event must not leave the staff and traveller totals different after settlement.
      await Promise.all(
        snapshot.stale.map((invoice) => syncInvoice(member.orgId, invoice, member.userId)),
      );

      const attempt = await withOrg(member.orgId, async (tx) => {
        const booking = await lockBooking(tx, payment.bookingId);

        if (await activeRefund(tx, booking.id)) throw refundUnconfirmed();

        const quote = quoteOf({ ...snapshot, booking });

        return reserveRefund(
          tx,
          member,
          {
            bookingId: booking.id,
            paymentId: payment.id,
            fingerprint,
            requestKey,
            amount: amountOf(input, quote),
            manual: input.manual,
          },
          input.reason,
        );
      });

      return dispatch(member, payment, attempt, input, snapshot.booking.currency);
    });
  });

const checkRefund = callsCore(...permissions)
  .route({ summary: 'Check Core for a settled refund without resending the request' })
  .input(RefundSelection)
  .output(z.object({ settled: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const rows = await withOrg(member.orgId, async (tx) => {
      const selected = await loadPayment(tx, input);
      const attempt = await activeRefund(tx, selected.bookingId);

      return attempt
        ? {
            attempt,
            payment: await loadPayment(tx, {
              bookingId: selected.bookingId,
              paymentId: attempt.paymentId,
            }),
          }
        : null;
    });

    return { settled: !!rows && !!(await recover(member, rows.attempt, rows.payment)) };
  });

export const refundProcedures = { refund, refundQuote, checkRefund };
