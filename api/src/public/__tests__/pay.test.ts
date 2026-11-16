import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { channelWithKey, shop, text, useWebsiteApi } from './website.ts';

const { call, book } = useWebsiteApi();

const booked = async (deposit = 300_000) => {
  const { org, client, tour, departure, key } = await shop(10);
  const made = await book(key, departure.id);
  const id = text(made.body.id);

  await client.bookings.update({ id, depositAmount: deposit });

  const pay = async (part?: 'deposit' | 'balance') =>
    call(key, 'POST', `/bookings/${id}/payments`, part ? { part } : {});

  const open = () =>
    coreInvoices(org).filter(
      (invoice) => invoice.referenceId === id && invoice.status === 'pending',
    );

  return { org, client, tour, key, id, total: Number(made.body.totalAmount), pay, open };
};

describe('website payments', () => {
  it('asks for the deposit once however often the website retries', async () => {
    const { pay, open } = await booked();

    const tries = await Promise.all(Array.from({ length: 4 }, () => pay('deposit')));

    expect(new Set(tries.map((answer) => answer.body.id)).size).toBe(1);
    expect(tries[0]?.body).toMatchObject({ amount: 300_000, status: 'pending' });
    expect((await pay('deposit')).body.id).toBe(tries[0]?.body.id);
    expect(open()).toHaveLength(1);
  });

  it('keeps one invoice open, so a traveller can never pay more than the booking costs', async () => {
    const { org, pay, open, total } = await booked();

    await pay('deposit');

    const rest = await pay('balance');

    expect(rest.body).toMatchObject({ amount: total });
    expect(open()).toHaveLength(1);

    const [only] = open();

    payInvoice(org, only?.id ?? '');

    expect((await pay('deposit')).status).toBe(409);
    expect((await pay('balance')).status).toBe(409);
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

  it('refuses to take money for a cancelled booking or another channel’s', async () => {
    const { client, tour, key, id, pay } = await booked();
    const rival = await channelWithKey(client, 'Rival');

    await client.listings.save({ channelId: rival.channel.id, tourId: tour.id });

    expect((await call(rival.key, 'POST', `/bookings/${id}/payments`, {})).status).toBe(404);

    await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Changed plans' });

    expect((await pay()).status).toBe(409);
  });
});
