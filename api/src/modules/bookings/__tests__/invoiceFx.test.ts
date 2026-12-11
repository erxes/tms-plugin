import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices, payInvoice, paymentsOf } from '#/test/fake-payments.ts';
import { acceptCurrencies, addRate } from '#/test/fake-rates.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const usdBooking = async () => {
  const org = newOrg();
  const staff = clientAs(org);
  const { departure } = await openDeparture(staff, 10, 14, 'USD');

  // The organisation's only gateway takes tugriks.
  acceptCurrencies(org, ['MNT']);

  const booking = await staff.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Synthetic traveller' }],
  });

  return { org, staff, booking };
};

describe('invoicing a currency no gateway takes', () => {
  it('asks for an exchange rate when there is none', async () => {
    const { staff, booking } = await usdBooking();

    const asked = staff.payments.request({ bookingId: booking.id, amount: 100_001 });

    await expect(asked).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(asked).rejects.toThrow('Settings › Exchange rates');
  });

  it('invoices tugriks at the rate in force and keeps the booking in dollars', async () => {
    const { org, staff, booking } = await usdBooking();

    addRate(org, 'USD', 3460);

    const payment = await staff.payments.request({ bookingId: booking.id, amount: 100_001 });

    expect(payment).toMatchObject({
      amount: 100_001,
      invoiceCurrency: 'MNT',
      invoiceAmount: 346_003_460,
      exchangeRate: 3460,
    });
    const [invoice] = coreInvoices(org);

    expect(invoice).toMatchObject({ id: payment.invoiceId, currency: 'MNT', amount: 346_003_460 });
    expect(invoice?.description).toBe(`Tour booking ${booking.number} (1,000.01 USD at 3,460)`);

    payInvoice(org, payment.invoiceId);

    expect(await staff.payments.refresh({ paymentId: payment.id })).toMatchObject({
      status: 'paid',
      paidAmount: 100_001,
    });
    expect(await staff.bookings.get({ id: booking.id })).toMatchObject({ paidAmount: 100_001 });
  });

  it('refunds in tugriks what the booking owes in dollars', async () => {
    const { org, staff, booking } = await usdBooking();

    addRate(org, 'USD', 3460);

    const payment = await staff.payments.request({ bookingId: booking.id, amount: 100_001 });

    payInvoice(org, payment.invoiceId);
    await staff.payments.refresh({ paymentId: payment.id });
    await staff.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

    const input = {
      bookingId: booking.id,
      paymentId: payment.id,
      reason: 'Cancellation refund',
      requestId: randomUUID(),
      cancellation: true,
    };

    expect(await staff.payments.refundQuote(input)).toMatchObject({
      totalPaid: 100_001,
      paymentRefundable: 100_001,
      maximum: 50_001,
    });
    expect(await staff.payments.refund(input)).toMatchObject({
      refundedAmount: 50_001,
      status: 'paid',
    });
    expect((await paymentsOf(org).refunds({ id: payment.invoiceId })).data).toEqual([
      expect.objectContaining({ amount: 173_003_460 }),
    ]);
    expect(await staff.bookings.get({ id: booking.id })).toMatchObject({
      refundedAmount: 50_001,
      refundDue: 0,
    });
  });
});
