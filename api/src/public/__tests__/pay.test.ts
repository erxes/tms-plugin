import { describe, expect, it } from 'vite-plus/test';
import { addGateway, coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { channelOnPortal, shop, text, usePortalApi } from './portal.ts';

const { call, book } = usePortalApi();

const booked = async (deposit = 300_000) => {
  const { org, client, tour, departure, key, channel } = await shop(10);

  // Two seats: half the deposit each.
  await client.settings.update({
    paymentTerms: {
      depositKind: 'per_passenger',
      deposit: deposit / 2,
      balanceDaysBefore: 0,
      installments: 0,
    },
  });

  const made = await book(key, departure.id);
  const id = text(made.body.id);

  const pay = async (part?: 'deposit' | 'balance') =>
    call(key, 'POST', `/bookings/${id}/payments`, part ? { part } : {});

  const open = () =>
    coreInvoices(org).filter(
      (invoice) => invoice.referenceId === id && invoice.status === 'pending',
    );

  return {
    org,
    client,
    tour,
    key,
    id,
    channelId: channel.id,
    total: Number(made.body.totalAmount),
    pay,
    open,
  };
};

describe('website payments', () => {
  it('asks for the deposit once however often the website retries', async () => {
    const { pay, open } = await booked();

    const tries = await Promise.all(Array.from({ length: 4 }, () => pay('deposit')));
    const made = tries.filter((answer) => answer.status === 200);

    expect(tries.every((answer) => [200, 409].includes(answer.status))).toBe(true);
    expect(new Set(made.map((answer) => answer.body.id)).size).toBe(1);
    expect(made[0]?.body).toMatchObject({ amount: 300_000, status: 'pending' });
    expect((await pay('deposit')).body.id).toBe(made[0]?.body.id);
    expect(open()).toHaveLength(1);
  });

  it('never opens more than is due when the website and the office ask at once', async () => {
    const { client, id, pay, open, total } = await booked();

    await Promise.allSettled([
      pay('deposit'),
      pay('balance'),
      pay('balance'),
      client.payments.request({ bookingId: id }),
      client.payments.request({ bookingId: id }),
    ]);

    expect(open().reduce((sum, invoice) => sum + invoice.amount, 0)).toBeLessThanOrEqual(total);
  });

  it('never lets open invoices add up to more than the booking costs', async () => {
    const { org, client, id, pay, open, total } = await booked();

    await pay('deposit');

    const rest = await pay('balance');

    expect(rest.body).toMatchObject({ amount: total - 300_000 });
    expect((await pay('balance')).body.id).toBe(rest.body.id);
    await expect(client.payments.request({ bookingId: id })).rejects.toMatchObject({
      status: 409,
    });

    const all = open();

    expect(all.reduce((sum, invoice) => sum + invoice.amount, 0)).toBe(total);

    for (const invoice of all) payInvoice(org, invoice.id);

    expect((await pay('deposit')).status).toBe(409);
    expect((await pay('balance')).status).toBe(409);
    expect((await client.bookings.get({ id })).paidAmount).toBe(total);
  });

  it('lets the office ask only for what the website’s open invoice leaves', async () => {
    const { client, id, pay, total } = await booked();

    await pay('deposit');

    await expect(client.payments.request({ bookingId: id, amount: total })).rejects.toMatchObject({
      status: 409,
    });
    await expect(client.payments.request({ bookingId: id })).resolves.toMatchObject({
      amount: total - 300_000,
    });
  });

  it('asks only for the rest once the deposit is paid, before TMS has heard of it', async () => {
    const { org, pay, open, total } = await booked();
    const deposit = await pay('deposit');

    const [invoice] = open();

    payInvoice(org, invoice?.id ?? '');

    expect((await pay('deposit')).status).toBe(409);

    const rest = await pay();

    expect(rest.status).toBe(200);
    expect(rest.body).toMatchObject({ amount: total - 300_000, status: 'pending' });
    expect(rest.body.id).not.toBe(deposit.body.id);
  });

  it('leaves the booking as the office sees it, and says when there is no booking', async () => {
    const { client, id, pay } = await booked();
    const before = (await client.bookings.get({ id })).updatedAt;

    await pay('deposit');
    await pay('deposit');

    expect((await client.bookings.get({ id })).updatedAt).toEqual(before);
    await expect(client.payments.request({ bookingId: 'no-such-booking' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('refuses to take money for a cancelled booking or another channel’s', async () => {
    const { org, client, tour, key, id, pay } = await booked();
    const rival = await channelOnPortal(org, client, 'Rival');

    await client.listings.save({ channelId: rival.channel.id, tourId: tour.id });

    expect((await call(rival.key, 'POST', `/bookings/${id}/payments`, {})).status).toBe(404);

    await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Changed plans' });

    expect((await pay()).status).toBe(409);
  });
});

describe('payment accounts on the website', () => {
  it('offers the channel’s accounts, pays through the picked one, and a new pick replaces the open invoice', async () => {
    const { org, client, key, id, channelId, pay, open } = await booked();
    const qpay = addGateway(org, 'QPay');
    const card = addGateway(org, 'Card', { integrationName: 'Golomt' });

    addGateway(org, 'Office transfer', { integrationName: 'Bank transfer' });
    await client.settings.setPayments({
      channelId,
      gatewayIds: [qpay.id, card.id],
      ebarimtId: null,
      bankTransfer: null,
    });

    const offered = await call(key, 'GET', '/payments/gateways');

    expect(offered.status).toBe(200);
    expect(Object.values(offered.body)).toEqual([
      { id: qpay.id, name: 'QPay', kind: 'QPay' },
      { id: card.id, name: 'Card', kind: 'Golomt' },
    ]);

    await pay('deposit');
    expect(open()).toMatchObject([{ gatewayId: qpay.id }]);

    const byCard = await call(key, 'POST', `/bookings/${id}/payments`, {
      part: 'deposit',
      gatewayId: card.id,
    });

    expect(byCard.status).toBe(200);
    expect(open()).toMatchObject([{ gatewayId: card.id, amount: 300_000 }]);

    const elsewhere = await call(key, 'POST', `/bookings/${id}/payments`, {
      gatewayId: 'not-offered',
    });

    expect(elsewhere.status).toBe(400);
  });
});
