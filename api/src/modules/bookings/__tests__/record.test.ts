import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices } from '#/test/fake-payments.ts';
import { auditOf, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

const booked = async (org = newOrg()) => {
  const client = clientAs(org);
  const { departure } = await openDeparture(client);

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(1),
  });

  return { org, client, booking };
};

describe('recording a bank transfer by hand', () => {
  it('counts the transfer as paid, as a paid core invoice, and records who did it', async () => {
    const { org, client, booking } = await booked();
    const part = Math.floor(booking.totalAmount / 2);

    const payment = await client.payments.record({
      bookingId: booking.id,
      amount: part,
      note: 'Khan Bank, from Bat',
    });

    expect(payment).toMatchObject({ amount: part, paidAmount: part, status: 'paid' });
    expect(coreInvoices(org).at(-1)).toMatchObject({
      id: payment.invoiceId,
      method: 'transfer',
      status: 'paid',
      referenceId: booking.id,
      metadata: { note: 'Khan Bank, from Bat' },
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      paidAmount: part,
      toPay: booking.totalAmount - part,
    });
    expect(
      (await auditOf(org)).filter(
        (entry) =>
          entry.action === 'tms.booking.payment_recorded' && entry.target_id === booking.id,
      ),
    ).toHaveLength(1);

    await client.payments.record({ bookingId: booking.id, amount: booking.totalAmount - part });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      paidAmount: booking.totalAmount,
      toPay: 0,
    });
  });

  it('refuses more than is left to pay, and a cancelled booking', async () => {
    const { client, booking } = await booked();

    await expect(
      client.payments.record({ bookingId: booking.id, amount: booking.totalAmount + 1 }),
    ).rejects.toMatchObject({ status: 409 });

    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

    await expect(
      client.payments.record({ bookingId: booking.id, amount: 1_000 }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('finds no booking of another organisation', async () => {
    const { booking } = await booked();

    await expect(
      clientAs(newOrg()).payments.record({ bookingId: booking.id, amount: 1_000 }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('lets only a member who records payments do it', async () => {
    const { org, booking } = await booked();
    const staff = clientAs(org, ['tms.booking.view', 'tms.payment.manage']);

    await expect(
      staff.payments.record({ bookingId: booking.id, amount: 1_000 }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
