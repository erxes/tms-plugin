import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { callsCore } from '#/orpc.ts';
import { conflict, Id } from '../shared.ts';
import { whilePaying } from './claim.ts';
import { RefundSelection, loadPayment, type SelectedPayment } from './refundBalances.ts';
import {
  activeRefund,
  fetchRefundInvoice,
  finishRefund,
  matchingRefunds,
  noteAttempt,
  type RefundAttempt,
} from './refundAttempts.ts';

const permissions = [PERMISSIONS.paymentManage, PERMISSIONS.bookingManage] as const;

export const recover = async (
  member: PluginMember,
  attempt: RefundAttempt,
  payment: SelectedPayment,
) => {
  const refunds = await matchingRefunds(member, attempt, payment);
  const row = refunds.find((candidate) => candidate.status === 'succeeded');

  if (!row) return null;

  return finishRefund(member, attempt, await fetchRefundInvoice(member, payment), row);
};

export const loadActive = async (tx: Tx, selected: SelectedPayment) => {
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
};

const isFailed = (row: Awaited<ReturnType<typeof matchingRefunds>>[number]) =>
  row.status === 'failed' && row.requestedByType === 'plugin';

const checkRefund = callsCore(...permissions)
  .route({ summary: 'Check Core for a settled refund without resending the request' })
  .input(RefundSelection)
  .output(z.object({ settled: z.boolean(), released: z.boolean(), canConfirmFailure: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const rows = await withOrg(member.orgId, async (tx) =>
      loadActive(tx, await loadPayment(tx, input)),
    );

    if (rows?.attempt.status === 'pending') {
      const { attempt } = rows;

      const released = await whilePaying(member.orgId, attempt.bookingId, () =>
        withOrg(member.orgId, (tx) =>
          noteAttempt(tx, member, attempt, 'rejected', { from: 'pending' }),
        ),
      );

      return { settled: false, released, canConfirmFailure: false };
    }

    if (!rows) return { settled: false, released: false, canConfirmFailure: false };

    const { attempt, payment } = rows;
    const receipts = await matchingRefunds(member, attempt, payment);
    const receipt = receipts.find((row) => row.status === 'succeeded');

    if (receipt) {
      await finishRefund(member, attempt, await fetchRefundInvoice(member, payment), receipt);

      return { settled: true, released: false, canConfirmFailure: false };
    }

    return { settled: false, released: false, canConfirmFailure: receipts.some(isFailed) };
  });

const confirmRefundFailure = callsCore(...permissions)
  .route({ summary: 'Close a failed Core refund after verifying final refusal with its provider' })
  .input(RefundSelection.extend({ attemptId: Id, evidence: z.string().trim().min(3).max(255) }))
  .output(z.object({ released: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const selected = await withOrg(member.orgId, (tx) => loadPayment(tx, input));

    return whilePaying(member.orgId, selected.bookingId, async () => {
      const rows = await withOrg(member.orgId, (tx) => loadActive(tx, selected));

      if (rows?.attempt.id !== input.attemptId || rows.attempt.status !== 'uncertain') {
        throw conflict('The refund attempt changed. Check its status again.');
      }

      const receipts = await matchingRefunds(member, rows.attempt, rows.payment);

      if (receipts.some((row) => row.status === 'succeeded') || !receipts.some(isFailed)) {
        throw conflict(
          'Core has no matching failed refund that can be closed. Check the refund status.',
        );
      }

      const released = await withOrg(member.orgId, (tx) =>
        noteAttempt(tx, member, rows.attempt, 'rejected', {
          from: 'uncertain',
          evidence: input.evidence,
        }),
      );

      return { released };
    });
  });

export const refundRecovery = { checkRefund, confirmRefundFailure };
