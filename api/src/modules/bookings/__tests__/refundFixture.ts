import { randomUUID } from 'node:crypto';
import { payInvoice, paymentsOf } from '#/test/fake-payments.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

export const paidBooking = async (days: number, amounts = [100_001], cancelled = true) => {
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
