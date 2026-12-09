import { describe, expect, it } from 'vite-plus/test';
import { addDays } from '#/lib/days.ts';
import { serveApi } from '#/test/core-http.ts';
import { type Client, clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

serveApi();

// A booking from a quotation is paid like any other: by the organisation's payment terms, on the
// price the customer agreed, which passenger changes never move.

const PRICE = 66_420_000;

const converted = async (client: Client) => {
  const enquiry = await enquiryFor(client);
  const { draft } = await pricedDraft(client, enquiry.id);

  await client.quotations.issue({ id: draft.id });
  await client.quotations.accept({ id: draft.id });

  const startDate = daysFromNow(40);

  const booking = await client.quotations.convert({
    quotationId: draft.id,
    startDate,
    travellers: [{}, { firstName: 'Bold' }, {}],
  });

  return { booking, startDate };
};

describe('the payment schedule of a booked quotation', () => {
  it('splits the agreed price by the organisation’s terms: a deposit now, the rest before the start', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 30, balanceDaysBefore: 14, installments: 0 },
    });

    const { booking, startDate } = await converted(client);
    const { schedule, totalAmount } = await client.bookings.get({ id: booking.id });

    expect(totalAmount).toBe(PRICE);
    expect(schedule.map(({ kind, amount, dueDate }) => ({ kind, amount, dueDate }))).toEqual([
      { kind: 'deposit', amount: PRICE * 0.3, dueDate: daysFromNow(0) },
      { kind: 'balance', amount: PRICE * 0.7, dueDate: addDays(startDate, -14) },
    ]);
  });

  it('keeps the agreed price and its schedule when a passenger is added', async () => {
    const client = clientAs(newOrg());
    const { booking } = await converted(client);
    const before = await client.bookings.get({ id: booking.id });

    await client.passengers.add({ bookingId: booking.id, firstName: 'Saraa', lastName: 'Bat' });

    const after = await client.bookings.get({ id: booking.id });

    expect(after.totalAmount).toBe(PRICE);
    expect(after.schedule).toEqual(before.schedule);
  });
});
