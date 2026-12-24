import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { auditOf, clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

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

  it('puts each payment on the booking’s activity, with how much came in', async () => {
    const { org, client, booking } = await booked();
    const rest = booking.totalAmount - 55_501;

    await client.payments.record({ bookingId: booking.id, amount: 55_501 });
    await client.payments.record({ bookingId: booking.id, amount: rest });

    const money = (await eventsOf(org)).filter(
      ({ type }) => type === 'tms.booking.payment_received' || type === 'tms.booking.paid',
    );

    expect(money).toMatchObject([
      {
        type: 'tms.booking.payment_received',
        entity_id: booking.id,
        payload: { amount: 55_501, paid: 55_501, currency: booking.currency },
      },
      {
        type: 'tms.booking.payment_received',
        payload: { amount: rest, paid: booking.totalAmount },
      },
      { type: 'tms.booking.paid' },
    ]);
    // In whole units, as members read money, not in the minor units it is stored in.
    expect(money[0]?.summary).toBe(`Received 555.01 MNT for booking ${booking.number}`);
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

  it('cancels an open online invoice first, so the booking is never paid twice', async () => {
    const { org, client, booking } = await booked();
    const online = await client.payments.request({ bookingId: booking.id });

    expect(coreInvoices(org).find((invoice) => invoice.id === online.invoiceId)?.status).toBe(
      'pending',
    );

    await client.payments.record({ bookingId: booking.id, amount: booking.totalAmount });

    expect(coreInvoices(org).find((invoice) => invoice.id === online.invoiceId)?.status).toBe(
      'cancelled',
    );
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      paidAmount: booking.totalAmount,
      toPay: 0,
    });
  });

  it('counts an online invoice paid meanwhile, and refuses a transfer for what it paid', async () => {
    const { org, client, booking } = await booked();
    const online = await client.payments.request({ bookingId: booking.id });

    // Paid at the gateway before core told TMS: recording finds it paid, not open.
    payInvoice(org, online.invoiceId);

    await expect(
      client.payments.record({ bookingId: booking.id, amount: booking.totalAmount }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      paidAmount: booking.totalAmount,
      toPay: 0,
    });
  });
});
