import { describe, expect, it } from 'vite-plus/test';
import { coreInvoices, whileInvoicing } from '#/test/fake-payments.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

describe('asking for a payment', () => {
  it('gets the invoice core already made when the first answer was lost', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', phone: '99001122' }],
    });

    // Core makes the invoice, and its answer never reaches TMS.
    whileInvoicing(org, async () => {
      throw new Error('connection reset');
    });

    await expect(
      client.payments.request({ bookingId: booking.id, amount: 100_000 }),
    ).rejects.toThrow('connection reset');

    const retried = await client.payments.request({ bookingId: booking.id, amount: 100_000 });

    expect(coreInvoices(org)).toHaveLength(1);
    expect(retried.invoiceId).toBe(coreInvoices(org)[0]?.id);

    const second = await client.payments.request({ bookingId: booking.id, amount: 100_000 });

    expect(second.invoiceId).not.toBe(retried.invoiceId);
    expect(coreInvoices(org)).toHaveLength(2);
  });
});
