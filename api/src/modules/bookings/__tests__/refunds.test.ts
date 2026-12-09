import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/client';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS as P } from '#/core.ts';
import { coreInvoices, payInvoice, paymentsOf, whileRefunding } from '#/test/fake-payments.ts';
import { auditOf, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const paidBooking = async (days: number, amounts = [100_001], cancelled = true) => {
  const org = newOrg();
  const staff = clientAs(org);
  const { departure } = await openDeparture(staff, 10, days);

  const booking = await staff.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Synthetic traveller' }],
  });

  const payments = [];

  for (const amount of amounts) {
    const row = await staff.payments.request({ bookingId: booking.id, amount });

    payInvoice(org, row.invoiceId);
    await staff.payments.refresh({ paymentId: row.id });
    payments.push(row);
  }

  if (cancelled) await staff.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

  const [payment, second] = payments;

  if (!payment) throw new Error('No synthetic payment');

  const input = {
    bookingId: booking.id,
    paymentId: payment.id,
    reason: 'Cancellation refund',
    requestId: randomUUID(),
    cancellation: cancelled,
  };

  const refunds = () => paymentsOf(org).refunds({ id: payment.invoiceId });

  return { org, booking, staff, payment, second, input, refunds };
};

describe('booking cancellation refunds', () => {
  it('allows no refund for a zero-percent policy, including an omitted amount and manual recording', async () => {
    const { staff, input, refunds } = await paidBooking(3);

    expect(await staff.payments.refundQuote(input)).toMatchObject({
      totalPaid: 100_001,
      authorized: 0,
      refunded: 0,
      remaining: 0,
      paymentRefundable: 100_001,
      maximum: 0,
    });
    await expect(staff.payments.refund(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      staff.payments.refund({ ...input, amount: 1, manual: true }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await refunds()).data).toEqual([]);
  });

  it('rounds a partial entitlement once in minor units and never refunds the whole invoice by default', async () => {
    const { staff, input, refunds, booking, payment } = await paidBooking(14);
    const before = await staff.bookings.get({ id: booking.id });

    await expect(staff.payments.refund({ ...input, amount: 50_002 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(staff.payments.refund({ ...input, amount: 500.001 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    const done = await staff.payments.refund(input);

    expect(done).toMatchObject({
      id: payment.id,
      invoiceId: payment.invoiceId,
      refundedAmount: 50_001,
      status: 'paid',
    });
    expect((await refunds()).data).toEqual([expect.objectContaining({ amount: 50_001 })]);
    expect(await staff.bookings.get({ id: booking.id })).toMatchObject({
      id: booking.id,
      passengers: before.passengers,
      paidAmount: before.paidAmount,
      refundedAmount: 50_001,
      refundDue: 0,
    });
  });

  it('counts prior refunds across invoices and limits each payment separately', async () => {
    const { staff, input, refunds, second, org } = await paidBooking(14, [20_000, 180_000]);

    if (!second) throw new Error('No second payment');

    expect(await staff.payments.refundQuote(input)).toMatchObject({
      remaining: 100_000,
      paymentRefundable: 20_000,
      maximum: 20_000,
    });
    await expect(staff.payments.refund({ ...input, amount: 20_001 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await staff.payments.refund(input);
    const next = { ...input, paymentId: second.id, requestId: randomUUID() };

    // Core also has an earlier refund on the second invoice that TMS has yet to receive.
    await paymentsOf(org).refund({ id: second.invoiceId, amount: 10_000, reason: 'Prior receipt' });

    expect(await staff.payments.refundQuote(next)).toMatchObject({
      authorized: 100_000,
      refunded: 30_000,
      remaining: 70_000,
      maximum: 70_000,
    });
    await expect(staff.payments.refund({ ...next, amount: 70_001 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await staff.payments.refund(next)).toMatchObject({ refundedAmount: 80_000 });
    expect((await refunds()).data).toHaveLength(1);
    expect(await staff.bookings.get({ id: input.bookingId })).toMatchObject({
      refundedAmount: 100_000,
      refundDue: 0,
    });
  });

  it('reports a full-only gateway and records a completed external refund only when selected', async () => {
    const { staff, input, org, refunds } = await paidBooking(14);
    const [invoice] = coreInvoices(org);

    if (!invoice) throw new Error('No Core invoice');

    invoice.refundable.gateway = 'full';

    await expect(staff.payments.refund(input)).rejects.toThrow('provider cannot refund');
    expect((await refunds()).data).toEqual([]);
    expect(await staff.payments.refundQuote(input)).toMatchObject({
      refunded: 0,
      remaining: 50_001,
      gateway: 'full',
    });

    await staff.payments.refund({ ...input, manual: true, reason: 'Bank transfer already sent' });

    expect((await refunds()).data).toEqual([
      expect.objectContaining({ method: 'manual', status: 'succeeded', amount: 50_001 }),
    ]);
  });

  it('keeps async gateway receipts out of settled totals and does not dispatch them', async () => {
    for (const gatewayKind of ['paypal', 'wechatpay']) {
      const { org, staff, input, refunds } = await paidBooking(14);
      const [invoice] = coreInvoices(org);

      if (!invoice) throw new Error('No Core invoice');

      invoice.gatewayKind = gatewayKind;

      expect(await staff.payments.refundQuote(input)).toMatchObject({
        gateway: 'none',
        requiresExternalSettlement: true,
        remaining: 50_001,
        refunded: 0,
      });
      await expect(staff.payments.refund(input)).rejects.toThrow('can leave refunds pending');
      expect((await refunds()).data).toEqual([]);
    }
  });

  it('rejects a mismatched booking or currency and requires both refund permissions', async () => {
    const { staff, org, input, refunds } = await paidBooking(14);

    for (const permissions of [[P.paymentManage], [P.bookingManage]]) {
      const limited = clientAs(org, permissions);

      for (const request of [
        limited.payments.refund(input),
        limited.payments.refundQuote(input),
        limited.payments.checkRefund(input),
      ]) {
        await expect(request).rejects.toMatchObject({ code: 'FORBIDDEN' });
      }
    }

    const other = clientAs(newOrg());

    await expect(other.payments.refund(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.payments.refundQuote(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.payments.checkRefund(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      staff.payments.refund({ ...input, bookingId: 'different-booking' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const [invoice] = coreInvoices(org);

    if (!invoice) throw new Error('No Core invoice');
    invoice.currency = 'JPY';

    await expect(staff.payments.refund(input)).rejects.toThrow('does not match');
    expect((await refunds()).data).toEqual([]);
  });
});

describe('refund dispatch and reconciliation', () => {
  it('replays a successful full refund without creating history and refuses changed request details', async () => {
    const { staff, org, input, refunds } = await paidBooking(35);
    const done = await staff.payments.refund(input);

    expect(await staff.payments.refund(input)).toMatchObject({
      id: done.id,
      invoiceId: done.invoiceId,
      status: 'refunded',
      refundedAmount: 100_001,
    });
    await expect(staff.payments.refund({ ...input, amount: 99 })).rejects.toThrow(
      'different details',
    );
    expect((await refunds()).data).toHaveLength(1);
    expect(
      (await auditOf(org)).filter(({ action }) => action.startsWith('tms.booking.refund.')),
    ).toEqual([
      expect.objectContaining({
        action: 'tms.booking.refund.requested',
        target_id: input.bookingId,
      }),
      expect.objectContaining({
        action: 'tms.booking.refund.succeeded',
        target_id: input.bookingId,
      }),
    ]);
  });

  it('serializes concurrent refunds, including requests for two different invoices', async () => {
    const { staff, org, input, second, refunds } = await paidBooking(14, [90_000, 60_000]);

    if (!second) throw new Error('No second payment');

    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();

    whileRefunding(org, async () => {
      entered.resolve();
      await release.promise;
    });

    const first = staff.payments.refund(input);

    await entered.promise;

    try {
      expect(await staff.payments.refundQuote(input)).toMatchObject({
        activeStatus: 'pending',
        remaining: 75_000,
        refunded: 0,
      });
      await expect(staff.payments.refund(input)).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(
        staff.payments.refund({
          ...input,
          paymentId: second.id,
          requestId: randomUUID(),
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } finally {
      release.resolve();
      await first;
    }

    expect((await refunds()).data).toHaveLength(1);
    expect(await staff.payments.refundQuote(input)).toMatchObject({
      remaining: 0,
      refunded: 75_000,
    });
  });

  it('blocks new gateway and manual attempts following an unconfirmed gateway failure or timeout', async () => {
    for (const mode of ['failed', 'timeout'] as const) {
      const { staff, org, input, refunds } = await paidBooking(14);

      whileRefunding(org, async () => {
        if (mode === 'timeout') throw new Error('Connection timed out');

        return 'failed';
      });

      await expect(staff.payments.refund(input)).rejects.toThrow('outcome unconfirmed');
      await expect(staff.payments.refund(input)).rejects.toThrow('outcome unconfirmed');
      await expect(
        staff.payments.refund({ ...input, requestId: randomUUID(), manual: true }),
      ).rejects.toThrow('outcome unconfirmed');

      expect(await staff.payments.refundQuote(input)).toMatchObject({
        activeStatus: 'uncertain',
        refunded: 0,
        remaining: 50_001,
      });
      expect(await staff.payments.checkRefund(input)).toEqual({ settled: false });
      expect((await refunds()).data).toHaveLength(mode === 'failed' ? 1 : 0);
    }
  });

  it('allows a new reviewed attempt after a definitive pre-dispatch refusal', async () => {
    const { staff, org, input, refunds } = await paidBooking(14);

    whileRefunding(org, async () => {
      throw new ORPCError('PARTIAL_NOT_SUPPORTED', { status: 409 });
    });

    await expect(staff.payments.refund(input)).rejects.toThrow('Core refused');
    await expect(staff.payments.refund(input)).rejects.toThrow('Core refused');
    expect(await staff.payments.refundQuote(input)).toMatchObject({
      activeStatus: null,
      remaining: 50_001,
      refunded: 0,
    });
    expect((await refunds()).data).toEqual([]);
    expect(await staff.payments.refund({ ...input, requestId: randomUUID() })).toMatchObject({
      refundedAmount: 50_001,
    });
  });

  it('recovers a lost successful response by reading Core history without refunding twice', async () => {
    const { staff, org, input, refunds } = await paidBooking(14);

    whileRefunding(org, async () => 'lost-response');

    await expect(staff.payments.refund(input)).rejects.toThrow('outcome unconfirmed');
    expect(await staff.bookings.get({ id: input.bookingId })).toMatchObject({ refundedAmount: 0 });
    expect(await staff.payments.checkRefund(input)).toEqual({ settled: true });
    expect(await staff.payments.refund(input)).toMatchObject({ refundedAmount: 50_001 });
    expect(await staff.bookings.get({ id: input.bookingId })).toMatchObject({
      refundedAmount: 50_001,
      refundDue: 0,
    });
    expect((await refunds()).data).toHaveLength(1);
  });
});
