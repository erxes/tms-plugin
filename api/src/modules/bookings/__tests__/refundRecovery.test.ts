import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS as P } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { refundAttempts } from '#/db/schema/refunds.ts';
import { paymentsOf, whileRefunding } from '#/test/fake-payments.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { paidBooking } from './refundFixture.ts';

describe('recovering interrupted refunds', () => {
  it('clears a stranded reservation before dispatch without a Core write', async () => {
    const { staff, org, input, payment, refunds } = await paidBooking(14);

    await withOrg(org, (tx) =>
      tx.insert(refundAttempts).values({
        orgId: org,
        bookingId: input.bookingId,
        paymentId: payment.id,
        requestKey: input.requestId,
        fingerprint: 'synthetic-reservation',
        amount: 50_001,
        manual: false,
      }),
    );

    await expect(staff.payments.checkRefund(input)).resolves.toEqual({
      settled: false,
      released: true,
      canConfirmFailure: false,
    });
    expect((await refunds()).data).toHaveLength(0);
    await expect(staff.payments.refund(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      staff.payments.refund({ ...input, requestId: randomUUID() }),
    ).resolves.toMatchObject({ refundedAmount: 50_001 });
  });

  it('closes a failed Core receipt only with evidence and refuses tenant, permission and stale attempt mismatches', async () => {
    const { staff, org, input, refunds } = await paidBooking(14);

    whileRefunding(org, async () => 'failed');
    await expect(staff.payments.refund(input)).rejects.toThrow('outcome unconfirmed');

    const { activeAttempt } = await staff.payments.refundQuote(input);

    if (!activeAttempt) throw new Error('Expected a reserved refund');

    const review = {
      ...input,
      attemptId: activeAttempt.id,
      evidence: 'Synthetic provider case 42',
    };

    await expect(
      clientAs(org, [P.paymentManage]).payments.confirmRefundFailure(review),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(clientAs(newOrg()).payments.confirmRefundFailure(review)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      staff.payments.confirmRefundFailure({ ...review, attemptId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      staff.payments.confirmRefundFailure({ ...review, evidence: ' ' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(staff.payments.confirmRefundFailure(review)).resolves.toEqual({ released: true });
    expect((await refunds()).data).toHaveLength(1);
    await expect(staff.payments.refund(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      staff.payments.refund({ ...input, requestId: randomUUID() }),
    ).resolves.toMatchObject({ refundedAmount: 50_001 });
  });

  it('reconciles a completed external record against the exact Core invoice, amount and reference', async () => {
    const { staff, org, input, payment, refunds } = await paidBooking(14);

    whileRefunding(org, async () => {
      throw new Error('Connection timed out');
    });
    await expect(staff.payments.refund(input)).rejects.toThrow('outcome unconfirmed');

    const { activeAttempt } = await staff.payments.refundQuote(input);

    if (!activeAttempt) throw new Error('Expected a reserved refund');

    await expect(
      staff.payments.confirmRefundFailure({
        ...input,
        attemptId: activeAttempt.id,
        evidence: 'Synthetic missing Core receipt',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const recorded = await paymentsOf(org).refund({
      id: payment.invoiceId,
      amount: activeAttempt.amount,
      manual: true,
      reason: `${activeAttempt.settlementReference} Provider case 42`,
    });

    expect(await staff.payments.checkRefund(input)).toMatchObject({ settled: false });

    // Finance records the verified settlement as a Core user.
    const receipt = recorded.refund;

    Object.assign(receipt, { requestedByType: 'user', requestedBy: 'finance-user' });

    expect(await staff.payments.checkRefund(input)).toMatchObject({ settled: true });
    expect(await staff.payments.refund(input)).toMatchObject({ refundedAmount: 50_001 });
    expect((await refunds()).data).toHaveLength(1);
  });
});
