import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { coreCustomers, coreProducts } from '#/test/fake-core.ts';
import { runLinkJob, serveApi } from '#/test/core-http.ts';
import { ALL, type Client, clientAs, daysFromNow, eventsOf, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

serveApi();

const PRICE = 66_420_000;

/** The quoted travellers: no names yet, or one. */
const travellers = [{}, { firstName: 'Bold' }, {}];

/** An enquiry with its first option issued and accepted. */
const accepted = async (client: Client) => {
  const enquiry = await enquiryFor(client);
  const { draft } = await pricedDraft(client, enquiry.id);

  await client.quotations.issue({ id: draft.id });
  await client.quotations.accept({ id: draft.id });

  return { enquiry, quotation: draft };
};

describe('booking an accepted quotation', () => {
  it('books it at the agreed price on a private departure of a private trip', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { enquiry, quotation } = await accepted(client);
    const startDate = daysFromNow(40);

    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate,
      travellers,
    });

    expect(booking).toMatchObject({
      status: 'pending',
      totalAmount: PRICE,
      currency: 'MNT',
      quotationId: quotation.id,
      customerId: enquiry.customerId,
      price: {
        pricingMode: 'on_request',
        total: PRICE,
        lines: [
          {
            passengerType: 'group',
            quantity: 1,
            amount: PRICE,
            // Worded by the UI in the member's language; the label is English text for readers.
            labelKey: 'agreed_price',
            reference: `E-${enquiry.number} · #1 · v1`,
            label: `Agreed price · E-${enquiry.number} · #1 · v1`,
          },
        ],
      },
      notes: `E-${enquiry.number} · #1 · v1`,
    });

    const departure = await client.departures.get({ id: booking.departureId });
    const trip = await client.tours.get({ id: booking.tourId });
    const [itinerary] = await client.itineraries.list({ tourId: trip.id });

    expect(departure).toMatchObject({
      status: 'closed',
      startDate,
      capacity: 3,
      bookingCutoff: null,
    });
    expect(departure.fitPlanReviewedAt).toBeInstanceOf(Date);
    expect(trip).toMatchObject({
      kind: 'private',
      status: 'draft',
      scheduling: 'on_request',
      pricingMode: 'on_request',
      market: 'inbound',
      durationDays: 4,
      currency: 'MNT',
      productId: null,
    });
    expect(itinerary).toMatchObject({ status: 'published', dayCount: 4 });
    await expect(client.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
      status: 'booked',
    });
    await expect(client.quotations.get({ id: quotation.id })).resolves.toMatchObject({
      status: 'accepted',
      bookingId: booking.id,
    });
    expect(
      (await eventsOf(org)).find((event) => event.type === 'tms.quotation.booked'),
    ).toMatchObject({
      summary: `Booked quotation E-${enquiry.number} · #1 · v1 as ${booking.number}`,
    });
  });

  it('keeps the private trip out of the catalogue, the channels and core’s products', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { quotation } = await accepted(client);

    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate: daysFromNow(40),
      travellers,
    });

    expect((await client.tours.list({})).items.map((tour) => tour.id)).not.toContain(
      booking.tourId,
    );
    expect((await client.tours.list({ kind: 'private' })).items.map((tour) => tour.id)).toEqual([
      booking.tourId,
    ]);

    const channel = await client.channels.create({ name: 'Website' });

    await expect(
      client.listings.save({ channelId: channel.id, tourId: booking.tourId }),
    ).rejects.toThrow('A private trip is never listed');

    // The link job makes core products for catalogue tours only; a payment needs none.
    const products = coreProducts(org).length;

    expect((await runLinkJob(org)).status).toBe(204);
    expect(coreProducts(org)).toHaveLength(products);
    await expect(
      client.payments.request({ bookingId: booking.id, amount: 1_000_000 }),
    ).resolves.toMatchObject({ amount: 1_000_000 });

    // Copied, the trip becomes a product: its programme is reusable.
    const copy = await client.tours.duplicate({ id: booking.tourId, name: 'Gobi classic' });

    expect(copy).toMatchObject({ kind: 'product', status: 'draft' });
  });

  it('books a customer who does not travel: every quoted traveller is a name on the booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { enquiry, quotation } = await accepted(client);
    const customers = coreCustomers(org).length;

    // The customer's choice is explicit; without one they do not travel.
    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate: daysFromNow(40),
      travellers,
    });

    expect(coreCustomers(org)).toHaveLength(customers);
    expect(booking.customerId).toBe(enquiry.customerId);

    const detail = await client.bookings.get({ id: booking.id });

    expect(
      detail.passengers.map((row) => [
        row.passengerType,
        row.customerId,
        row.travellerOnly,
        row.firstName,
      ]),
    ).toEqual([
      ['adult', null, true, ''],
      ['adult', null, true, 'Bold'],
      ['child', null, true, ''],
    ]);

    // The hourly link job leaves traveller-only passengers alone.
    await runLinkJob(org);
    expect(coreCustomers(org)).toHaveLength(customers);

    const child = detail.passengers[2];

    await expect(
      client.passengers.update({ id: child?.id ?? '', firstName: 'Anu', lastName: 'Bold' }),
    ).resolves.toMatchObject({ firstName: 'Anu', lastName: 'Bold', travellerOnly: true });
  });

  it('links a travelling customer to the row the member picks, keeping the quoted travellers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { enquiry, quotation } = await accepted(client);
    const customers = coreCustomers(org).length;

    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate: daysFromNow(40),
      customerSlot: 1,
      travellers: [{ firstName: 'Bold' }, { firstName: 'Ignored' }, {}],
    });

    expect(coreCustomers(org)).toHaveLength(customers);

    const detail = await client.bookings.get({ id: booking.id });

    expect(
      detail.passengers.map((row) => [
        row.passengerType,
        row.customerId,
        row.travellerOnly,
        row.firstName,
      ]),
    ).toEqual([
      ['adult', null, true, 'Bold'],
      ['adult', enquiry.customerId, false, 'Saraa'],
      ['child', null, true, ''],
    ]);
    await expect(
      client.passengers.update({ id: detail.passengers[1]?.id ?? '', firstName: 'Other' }),
    ).rejects.toThrow("Change this passenger's name on their customer");
    await expect(client.departures.get({ id: booking.departureId })).resolves.toMatchObject({
      capacity: 3,
    });
  });

  it('books once, however many times or at once it is asked', async () => {
    const client = clientAs(newOrg());
    const { quotation } = await accepted(client);

    const ask = () =>
      client.quotations.convert({
        quotationId: quotation.id,
        startDate: daysFromNow(40),
        travellers,
      });

    const [first, second] = await Promise.all([ask(), ask()]);
    const third = await ask();

    expect(new Set([first.id, second.id, third.id]).size).toBe(1);
    expect((await client.bookings.list({ limit: 50 })).items).toHaveLength(1);
  });

  it('keeps the agreed price when the passengers change, and confirms as any booking', async () => {
    const client = clientAs(newOrg());
    const { quotation } = await accepted(client);

    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate: daysFromNow(40),
      travellers,
    });

    const detail = await client.bookings.get({ id: booking.id });

    await client.passengers.remove({ id: detail.passengers[2]?.id ?? '' });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: PRICE,
    });
    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
      totalAmount: PRICE,
    });
  });

  it('is paid by recorded bank transfer like any booking, at the agreed price', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { quotation } = await accepted(client);

    const booking = await client.quotations.convert({
      quotationId: quotation.id,
      startDate: daysFromNow(40),
      travellers,
    });

    const deposit = Math.floor(PRICE / 3);

    await client.payments.record({ bookingId: booking.id, amount: deposit, note: 'Deposit' });
    await client.payments.record({ bookingId: booking.id, amount: PRICE - deposit });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: PRICE,
      paidAmount: PRICE,
      toPay: 0,
    });
    await expect(
      client.payments.record({ bookingId: booking.id, amount: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (await eventsOf(org)).filter(
        (event) => event.type === 'tms.booking.paid' && event.payload.bookingId === booking.id,
      ).length,
    ).toBeGreaterThan(0);
    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('refuses a quotation not accepted, a wrong traveller count, or a member who may not book', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);
    const at = { startDate: daysFromNow(40), travellers };

    await client.quotations.issue({ id: draft.id });
    await expect(client.quotations.convert({ quotationId: draft.id, ...at })).rejects.toThrow(
      'Only an accepted quotation is booked',
    );

    await client.quotations.accept({ id: draft.id });
    await expect(
      client.quotations.convert({
        quotationId: draft.id,
        ...at,
        travellers: travellers.slice(0, 2),
      }),
    ).rejects.toThrow('The quotation is for 3 travellers: give a row for each');
    await expect(
      client.quotations.convert({ quotationId: draft.id, ...at, customerSlot: 3 }),
    ).rejects.toThrow('The quotation has 3 travellers: the customer can take row 1 to 3');
    await expect(
      clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.bookingManage),
      ).quotations.convert({ quotationId: draft.id, ...at }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await client.bookings.list({ limit: 10 })).items).toEqual([]);
  });
});
