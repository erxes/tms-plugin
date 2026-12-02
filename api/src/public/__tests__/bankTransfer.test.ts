import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices } from '#/test/fake-payments.ts';
import { shop, text, usePortalApi } from './portal.ts';

const { call, book } = usePortalApi();

const KHAN = {
  offered: true,
  bankCode: '050000',
  accountNumber: '5012345678',
  recipient: 'Tal Tours',
};

const NONE = { gatewayIds: [], ebarimtId: null };

const ACCOUNT = {
  bankCode: '050000',
  bankName: 'Khan Bank',
  bankNameMn: 'Хаан банк',
  accountNumber: '5012345678',
  recipient: 'Tal Tours',
};

const KHAN_SHOWN = { offered: true, ...ACCOUNT };

describe('bank transfer on the website', () => {
  it('lists the channel’s own account, else the Tours default, and nothing while off or unset', async () => {
    const { client, key, channel } = await shop();
    const listed = async () => (await call(key, 'GET', '/payments/bank-transfer')).body;

    await expect(listed()).resolves.toEqual({ offered: false });

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });
    await expect(listed()).resolves.toEqual(KHAN_SHOWN);

    // The channel's own wins, and turned off there it is offered nowhere on the channel.
    await client.settings.setPayments({
      channelId: channel.id,
      ...NONE,
      bankTransfer: { ...KHAN, bankCode: '150000', recipient: 'Tal online' },
    });
    await expect(listed()).resolves.toEqual({
      ...KHAN_SHOWN,
      bankCode: '150000',
      bankName: 'Golomt Bank',
      bankNameMn: 'Голомт банк',
      recipient: 'Tal online',
    });

    await client.settings.setPayments({
      channelId: channel.id,
      ...NONE,
      bankTransfer: { ...KHAN, offered: false },
    });
    await expect(listed()).resolves.toEqual({ offered: false });
  });

  it('leaves a booking paid by transfer unpaid, with the amount and the reference to write', async () => {
    const { org, client, key, departure } = await shop();

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });
    await client.settings.update({
      paymentTerms: {
        depositKind: 'per_passenger',
        deposit: 150_000,
        balanceDaysBefore: 0,
        installments: 0,
      },
    });

    const made = await book(key, departure.id);
    const id = text(made.body.id);
    const total = Number(made.body.totalAmount);

    // An online invoice already open is cancelled: the traveller pays by transfer instead.
    await call(key, 'POST', `/bookings/${id}/payments`, {});

    const deposit = await call(key, 'POST', `/bookings/${id}/bank-transfer`, { part: 'deposit' });

    expect(deposit.status).toBe(200);
    expect(deposit.body).toEqual({
      ...ACCOUNT,
      bookingId: id,
      reference: made.body.number,
      amount: 300_000,
      currency: made.body.currency,
    });
    expect(
      coreInvoices(org).filter(
        (invoice) => invoice.referenceId === id && invoice.status === 'pending',
      ),
    ).toEqual([]);

    const rest = await call(key, 'POST', `/bookings/${id}/bank-transfer`, {});

    expect(rest.body).toMatchObject({ amount: total, reference: made.body.number });

    const after = await call(key, 'GET', `/bookings/${id}`);

    expect(after.body).toMatchObject({ status: made.body.status, paidAmount: 0 });
  });

  it('refuses a transfer where the channel offers none, and for a cancelled booking', async () => {
    const { client, key, departure } = await shop();
    const made = await book(key, departure.id);
    const id = text(made.body.id);

    expect((await call(key, 'POST', `/bookings/${id}/bank-transfer`, {})).status).toBe(400);

    await client.settings.setPayments({ ...NONE, bankTransfer: KHAN });
    await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Changed plans' });

    expect((await call(key, 'POST', `/bookings/${id}/bank-transfer`, {})).status).toBe(409);
  });
});
