import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { signedIn } from './access.ts';
import { shop, text, usePortalApi } from './portal.ts';

// A signed-in traveller pays their own booking by number: a bank transfer's details, and the
// booking as core's invoices stand. Another traveller's number answers 404.

const { book, asTraveller } = usePortalApi();

const KHAN = {
  offered: true,
  bankCode: '050000',
  accountNumber: '5012345678',
  recipient: 'Tal Tours',
};

const owned = async () => {
  const site = await shop(10);
  const traveller = await signedIn(site.org, site.portalId);
  const made = await book(site.key, site.departure.id, 2, traveller.token);
  const number = text(made.body.number);
  const me = { key: site.key, token: traveller.token };

  const stranger = {
    key: site.key,
    token: (await signedIn(site.org, site.portalId, 'Stranger')).token,
  };

  return {
    ...site,
    number,
    me,
    stranger,
    total: Number(made.body.totalAmount),
    id: text(made.body.id),
  };
};

describe('a signed-in traveller paying their own booking', () => {
  it('reads its payment schedule and what is left of the total from TMS', async () => {
    const { client, id, number, me, total, departure } = await owned();
    const today = new Date().toISOString().slice(0, 10);

    await client.bookings.setSchedule({
      id,
      rows: [
        { kind: 'deposit', dueDate: today, amount: 30_000 },
        { kind: 'balance', dueDate: departure.startDate, amount: total - 30_000 },
      ],
    });

    const shown = await asTraveller(me, 'GET', `/me/bookings/${number}`);

    expect(shown.body).toMatchObject({
      toPay: total,
      schedule: [
        { kind: 'deposit', amount: 30_000 },
        { kind: 'balance', amount: total - 30_000 },
      ],
    });
  });

  it('gets the bank account, the amount and the reference for a transfer', async () => {
    const { client, number, me, stranger, total } = await owned();

    await client.settings.setPayments({ gatewayIds: [], ebarimtId: null, bankTransfer: KHAN });

    const mine = await asTraveller(me, 'POST', `/me/bookings/${number}/bank-transfer`, {});
    const theirs = await asTraveller(stranger, 'POST', `/me/bookings/${number}/bank-transfer`, {});

    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({
      accountNumber: '5012345678',
      reference: number,
      amount: total,
    });
    expect(theirs.status).toBe(404);
  });

  it('shows the booking paid only once core says its invoice is paid', async () => {
    const { org, number, me, stranger, total, id } = await owned();

    await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {});

    const before = await asTraveller(me, 'POST', `/me/bookings/${number}/payments/refresh`);

    expect(before.body).toMatchObject({ paidAmount: 0 });

    const invoice = coreInvoices(org).find((row) => row.referenceId === id);

    payInvoice(org, invoice?.id ?? '');

    const after = await asTraveller(me, 'POST', `/me/bookings/${number}/payments/refresh`);
    const theirs = await asTraveller(stranger, 'POST', `/me/bookings/${number}/payments/refresh`);

    expect(after.body).toMatchObject({ paidAmount: total });
    expect(theirs.status).toBe(404);
  });
});
