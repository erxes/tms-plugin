import { describe, expect, it } from 'vite-plus/test';
import { CLOSE_INVOICES_JOB } from '#/core.ts';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { coreInvoices, payInvoice, whileInvoicing } from '#/test/fake-payments.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const closingJobs = async (org: string) =>
  (await runQueuedJobs(org)).filter((job) => job.name === CLOSE_INVOICES_JOB);

const withInvoice = async (client: Client, departureId: string) => {
  const booking = await client.bookings.create({
    departureId,
    passengers: [{ firstName: 'Bat', phone: '99001122' }],
  });

  const payment = await client.payments.request({ bookingId: booking.id, amount: 100_000 });

  return { booking, payment };
};

const invoiceStatus = (org: string, id: string) =>
  coreInvoices(org).find((invoice) => invoice.id === id)?.status;

describe('cancelling a booking', () => {
  it('cancels its open invoices in core, so nobody can pay them', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const { booking, payment } = await withInvoice(client, departure.id);

    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

    expect(invoiceStatus(org, payment.invoiceId)).toBe('pending');
    expect(await closingJobs(org)).toEqual([
      { name: CLOSE_INVOICES_JOB, payload: { bookingId: booking.id }, status: 204 },
    ]);
    expect(invoiceStatus(org, payment.invoiceId)).toBe('cancelled');

    const shown = await client.bookings.get({ id: booking.id });

    expect(shown.payments).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });

  it('keeps an invoice paid before core closed it, and counts the money', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const { booking, payment } = await withInvoice(client, departure.id);

    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });
    payInvoice(org, payment.invoiceId);

    expect((await closingJobs(org)).map(({ status }) => status)).toEqual([204]);
    expect(invoiceStatus(org, payment.invoiceId)).toBe('paid');
    expect(await client.bookings.get({ id: booking.id })).toMatchObject({
      paidAmount: 100_000,
      payments: [expect.objectContaining({ status: 'paid' })],
    });
  });

  it("closes every booking's invoices when the departure is cancelled, and queues nothing without one", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const first = await withInvoice(client, departure.id);
    const second = await withInvoice(client, departure.id);

    await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Dorj', phone: '99001133' }],
    });
    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });

    expect(await closingJobs(org)).toHaveLength(2);
    expect(invoiceStatus(org, first.payment.invoiceId)).toBe('cancelled');
    expect(invoiceStatus(org, second.payment.invoiceId)).toBe('cancelled');
  });

  it('closes an invoice core made while the booking was being cancelled', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', phone: '99001122' }],
    });

    whileInvoicing(org, () => client.bookings.cancel({ id: booking.id, reason: 'Changed plans' }));

    await expect(
      client.payments.request({ bookingId: booking.id, amount: 100_000 }),
    ).rejects.toMatchObject({ status: 409, message: 'This booking is cancelled' });

    const [made] = coreInvoices(org);

    expect(made?.status).toBe('pending');
    expect((await closingJobs(org)).map(({ status }) => status)).toEqual([204]);
    expect(made?.status).toBe('cancelled');
  });
});
