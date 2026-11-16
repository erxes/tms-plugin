import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addTaxCompany, setEbarimtOn } from '#/test/fake-ebarimt.ts';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const bookingIn = async (client: Client) => {
  const { departure } = await openDeparture(client);

  return client.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Bat', phone: '99001122' }],
  });
};

/** A paid payment of 300,000, as core reports it after the customer pays. */
const paidPayment = async (org: string, client: Client, buyer = {}) => {
  const booking = await bookingIn(client);

  const payment = await client.payments.request({
    bookingId: booking.id,
    amount: 300_000,
    ...buyer,
  });

  payInvoice(org, payment.invoiceId);
  await client.payments.refresh({ paymentId: payment.id });

  return { booking, payment };
};

describe('who the tax receipt is for', () => {
  it('sends a company registration number to core with the invoice', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const booking = await bookingIn(client);

    await client.payments.request({ bookingId: booking.id, amount: 300_000, companyNo: '5317878' });

    expect(coreInvoices(org)).toMatchObject([{ taxBuyer: { companyNo: '5317878' } }]);
  });

  it("sends a person's eBarimt number, and nothing for a person without one", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const booking = await bookingIn(client);

    await client.payments.request({ bookingId: booking.id, amount: 100, consumerNo: '12345678' });
    await client.payments.request({ bookingId: booking.id, amount: 100 });

    expect(coreInvoices(org).map((invoice) => invoice.taxBuyer)).toEqual([
      { consumerNo: '12345678' },
      null,
    ]);
  });

  it('asks core for no receipt, which then issues none', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { booking } = await paidPayment(org, client, { taxReceipt: false });

    expect(coreInvoices(org)).toMatchObject([{ taxReceipt: false, taxBuyer: null }]);
    await expect(client.receipts.list({ bookingId: booking.id })).resolves.toEqual([]);
    await expect(
      client.payments.request({ bookingId: booking.id, taxReceipt: false, consumerNo: '12345678' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses a malformed number, or a company and a person at once', async () => {
    const client = clientAs(newOrg());
    const booking = await bookingIn(client);

    await expect(
      client.payments.request({ bookingId: booking.id, companyNo: '12' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.payments.request({
        bookingId: booking.id,
        companyNo: '5317878',
        consumerNo: '12345678',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe("a booking's receipts", () => {
  it('lists what core issued for its paid invoices', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { booking, payment } = await paidPayment(org, client, { consumerNo: '12345678' });

    await expect(client.receipts.list({ bookingId: booking.id })).resolves.toMatchObject([
      {
        invoiceId: payment.invoiceId,
        kind: 'put',
        status: 'success',
        buyerType: 'B2C_RECEIPT',
        consumerNo: '12345678',
        totalAmount: 300_000,
        inactiveAt: null,
      },
    ]);
  });

  it("shows another booking's or organisation's receipts to no one", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { booking } = await paidPayment(org, client);
    const other = await bookingIn(client);

    await expect(client.receipts.list({ bookingId: other.id })).resolves.toEqual([]);
    await expect(clientAs(newOrg()).receipts.list({ bookingId: booking.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
  });

  it('needs the booking view permission', async () => {
    const org = newOrg();
    const { booking } = await paidPayment(org, clientAs(org));

    await expect(
      clientAs(org, [PERMISSIONS.view]).receipts.list({ bookingId: booking.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('changing the buyer', () => {
  it('replaces the issued receipt with one for the company', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { booking, payment } = await paidPayment(org, client);

    addTaxCompany(org, '5317878', 'Gobi Travel LLC');

    await expect(
      client.receipts.setBuyer({ paymentId: payment.id, companyNo: '5317878' }),
    ).resolves.toEqual({ ok: true });

    const [replacement, replaced] = await client.receipts.list({ bookingId: booking.id });

    expect(replacement).toMatchObject({
      buyerType: 'B2B_RECEIPT',
      customerName: 'Gobi Travel LLC',
      previousId: replaced?.id,
      inactiveAt: null,
    });
    expect(replaced?.inactiveAt).toEqual(expect.any(String));
  });

  it('returns the receipt for no receipt, and issues one again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { booking, payment } = await paidPayment(org, client);

    await client.receipts.setBuyer({ paymentId: payment.id, taxReceipt: false });

    expect(coreInvoices(org)).toMatchObject([{ taxReceipt: false }]);

    const [returned, issued] = await client.receipts.list({ bookingId: booking.id });

    expect(returned).toMatchObject({ kind: 'return', previousId: issued?.id });
    expect(issued?.inactiveAt).toEqual(expect.any(String));

    await client.receipts.setBuyer({
      paymentId: payment.id,
      taxReceipt: true,
      consumerNo: '12345678',
    });

    expect(coreInvoices(org)).toMatchObject([
      { taxReceipt: true, taxBuyer: { consumerNo: '12345678' } },
    ]);
    await expect(client.receipts.list({ bookingId: booking.id })).resolves.toMatchObject([
      { kind: 'put', consumerNo: '12345678', inactiveAt: null },
      { kind: 'return' },
      { kind: 'put' },
    ]);
  });

  it("says when the tax office doesn't know the company, or eBarimt is off", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { payment } = await paidPayment(org, client);

    await expect(
      client.receipts.setBuyer({ paymentId: payment.id, companyNo: '1234567' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tax office has no company with this number',
    });

    setEbarimtOn(org, false);

    await expect(
      client.receipts.setBuyer({ paymentId: payment.id, consumerNo: '12345678' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'eBarimt is not set up in erxes settings',
    });
  });

  it('only changes a paid payment, for a member who manages payments', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const booking = await bookingIn(client);
    const pending = await client.payments.request({ bookingId: booking.id, amount: 100 });

    await expect(
      client.receipts.setBuyer({ paymentId: pending.id, consumerNo: '12345678' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      clientAs(org, [PERMISSIONS.bookingView]).receipts.setBuyer({
        paymentId: pending.id,
        consumerNo: '12345678',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs(newOrg()).receipts.setBuyer({ paymentId: pending.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
