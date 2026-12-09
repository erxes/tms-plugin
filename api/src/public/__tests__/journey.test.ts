import { describe, expect, it } from 'vite-plus/test';
import { deliver, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { daysFromNow } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';
import { channelOnPortal, shop, text, tokens, usePortalApi } from './portal.ts';

// A traveller's whole way through the portal API, as a channel's website and its signed-in
// traveller call it, with the office's steps through the member API.

const { call, asTraveller } = usePortalApi();

serveApi();

/** A core customer signed in to the channel's portal. */
const signedIn = async (org: string, portalId: string, key: string, firstName = 'Saraa') => {
  const customer = addCustomer(org, {
    firstName,
    lastName: 'Dorj',
    primaryEmail: `${firstName.toLowerCase()}@example.mn`,
    primaryPhone: '99112233',
  });

  return { id: customer.id, key, token: await tokens().customer(org, customer.id, portalId) };
};

/** Pays every open invoice of the booking, as the gateway would, and core says so to TMS. */
const settle = async (org: string, bookingId: string) => {
  const open = coreInvoices(org).filter(
    (invoice) => invoice.referenceId === bookingId && invoice.status === 'pending',
  );

  for (const invoice of open) {
    payInvoice(org, invoice.id);
    await deliver(org, 'core.payment.paid', invoice.id, {
      invoiceId: invoice.id,
      referenceType: 'tms_booking',
    });
  }
};

/** A booking of `count` travellers on the departure, as a website sends it. */
const order = (departureId: string, count: number) => ({
  departureId,
  contactName: 'Bat',
  contactEmail: 'bat@example.mn',
  passengers: Array.from({ length: count }, (_, n) => ({ firstName: `Guest ${n}` })),
});

const passengers = [
  { firstName: 'Saraa', email: 'saraa@example.mn' },
  { firstName: 'Bold', documentNumber: 'E1234567' },
];

describe('the customer journey through the portal', () => {
  it('finds a published tour, quotes, holds, books, pays, confirms and sees it under /me', async () => {
    const { org, client, tour, departure, key, portalId } = await shop(10);
    const me = await signedIn(org, portalId, key);

    // The tour's words in English, published: the public reads them.
    await client.tours.update({ id: tour.id, market: 'inbound', summary: 'Элс, хавцал' });
    await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      name: 'Gobi in three days',
    });
    await client.tours.publishChanges({ id: tour.id });

    const listed = await call(key, 'GET', '/tours?language=en');

    expect(listed.body).toMatchObject({
      items: [{ id: tour.id, name: 'Gobi in three days', market: 'inbound' }],
    });

    const shown = await call(key, 'GET', `/tours/${tour.id}?language=en`);

    expect(shown.body).toMatchObject({ pricingMode: 'per_person', scheduling: 'scheduled' });
    expect(Array.isArray(shown.body.itinerary) && shown.body.itinerary.length).toBe(3);
    expect((await call(key, 'GET', `/departures?tourId=${tour.id}`)).body).toMatchObject({
      items: [{ id: departure.id, availableSeats: 10 }],
    });

    const quote = await call(key, 'POST', '/quotes', {
      departureId: departure.id,
      passengers: [{ passengerType: 'adult' }, { passengerType: 'adult' }],
    });

    expect(quote.status).toBe(200);

    // Two seats held, then booked for the signed-in traveller.
    const hold = await call(key, 'POST', '/capacity-holds', {
      departureId: departure.id,
      seats: 2,
    });

    const booked = await call(
      key,
      'POST',
      `/capacity-holds/${text(hold.body.id)}/confirm`,
      { contactName: 'Saraa Dorj', contactEmail: 'saraa@example.mn', passengers },
      me.token,
    );

    expect(booked).toMatchObject({ status: 200, body: { totalAmount: quote.body.total } });

    const number = text(booked.body.number);
    const id = text(booked.body.id);

    // The deposit, then the rest, paid online from /me.
    await client.bookings.setSchedule({
      id,
      rows: [
        { kind: 'deposit', dueDate: new Date().toISOString().slice(0, 10), amount: 300_000 },
        {
          kind: 'balance',
          dueDate: departure.startDate,
          amount: Number(quote.body.total) - 300_000,
        },
      ],
    });
    expect(
      (await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, { part: 'deposit' })).body,
    ).toMatchObject({ amount: 300_000 });
    await settle(org, id);
    await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {});
    await settle(org, id);

    const mine = await asTraveller(me, 'GET', `/me/bookings/${number}`);

    expect(mine.body).toMatchObject({
      number,
      status: 'confirmed',
      tourName: tour.name,
      startDate: departure.startDate,
      endDate: departure.endDate,
      paidAmount: quote.body.total,
      toPay: 0,
      passengers: [{ firstName: 'Saraa' }, { firstName: 'Bold' }],
    });
    expect(Array.isArray(mine.body.itinerary) && mine.body.itinerary.length).toBe(3);
    expect(JSON.stringify(mine.body)).not.toContain('E1234567');
    expect((await asTraveller(me, 'GET', '/me/bookings')).body).toMatchObject({
      0: { number, toPay: 0 },
    });

    // Another traveller of the same portal never sees it.
    const other = await signedIn(org, portalId, key, 'Tuul');

    expect((await asTraveller(other, 'GET', `/me/bookings/${number}`)).status).toBe(404);
  });

  it('books a group tour at its one price, and refuses a tour priced on request', async () => {
    const { client, key } = await shop(10);

    /** A published one-day tour in this pricing mode, listed on the shop's channel, with a departure. */
    const listed = async (pricingMode: 'per_group' | 'on_request') => {
      const tour = await client.tours.create({
        name: `Terelj ${pricingMode}`,
        durationDays: 1,
        currency: 'MNT',
        market: 'domestic',
        description: 'A day in the park.',
        pricingMode,
      });

      const draft = await client.itineraries.createDraft({ tourId: tour.id });

      await client.itineraries.saveDays({
        id: draft.id,
        days: [{ dayNumber: 1, title: 'Terelj' }],
      });
      await client.itineraries.publish({ id: draft.id });

      if (pricingMode === 'per_group') {
        await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 2_500_000 });
      }

      await client.tours.setStatus({ id: tour.id, status: 'published' });

      const departure = await client.departures.create({
        tourId: tour.id,
        startDate: daysFromNow(30),
        capacity: 10,
      });

      await client.departures.open({ id: departure.id });

      const [channel] = (await client.channels.list({})).items;

      await client.listings.save({ channelId: channel?.id ?? '', tourId: tour.id });

      return departure;
    };

    const group = await listed('per_group');
    const asked = await listed('on_request');

    expect((await call(key, 'POST', '/bookings', order(group.id, 3))).body).toMatchObject({
      totalAmount: 2_500_000,
      price: { pricingMode: 'per_group' },
    });

    const refused = await call(key, 'POST', '/bookings', order(asked.id, 2));

    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain('PRICE_ON_REQUEST');
  });

  it('books an accepted quotation for the customer, who sees and pays it under /me', async () => {
    const { org, client, key, portalId } = await shop(10);
    const me = await signedIn(org, portalId, key);
    const enquiry = await enquiryFor(client, { customerId: me.id });
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });
    await client.quotations.accept({ id: draft.id });

    const booking = await client.quotations.convert({
      quotationId: draft.id,
      startDate: daysFromNow(40),
      travellers: [{}, { firstName: 'Bold' }, {}],
    });

    // The office's booking is the customer's: it shows under /me with its programme.
    const mine = await asTraveller(me, 'GET', `/me/bookings/${booking.number}`);

    expect(mine.body).toMatchObject({
      number: booking.number,
      status: 'pending',
      toPay: booking.totalAmount,
    });
    expect(Array.isArray(mine.body.itinerary) && mine.body.itinerary.length).toBeGreaterThan(0);
    expect((await asTraveller(me, 'GET', '/me/bookings')).body).toMatchObject({
      0: { number: booking.number },
    });

    // The office records a transfer; the customer pays the rest online.
    const part = Math.floor(booking.totalAmount / 2);

    await client.payments.record({ bookingId: booking.id, amount: part, note: 'Khan Bank' });
    await asTraveller(me, 'POST', `/me/bookings/${booking.number}/payments`, {});
    await settle(org, booking.id);

    expect((await asTraveller(me, 'GET', `/me/bookings/${booking.number}`)).body).toMatchObject({
      paidAmount: booking.totalAmount,
      toPay: 0,
    });

    // Never on sale: not in the catalogue, not by its id.
    expect((await call(key, 'GET', `/tours/${booking.tourId}`)).status).toBe(404);

    // Another channel's portal shows the customer's office booking too, never a channel's.
    const rival = await channelOnPortal(org, client, 'Rival');

    const there = {
      ...me,
      token: await tokens().customer(org, me.id, rival.portalId),
      key: rival.key,
    };

    expect((await asTraveller(there, 'GET', `/me/bookings/${booking.number}`)).status).toBe(200);
  });

  it('cancels a paid booking with the policy refund, refunds it, and /me says so', async () => {
    const { org, client, departure, key, portalId } = await shop(10);
    const me = await signedIn(org, portalId, key);

    const booked = await call(
      key,
      'POST',
      '/bookings',
      {
        departureId: departure.id,
        contactName: 'Saraa Dorj',
        contactEmail: 'saraa@example.mn',
        passengers,
      },
      me.token,
    );

    const id = text(booked.body.id);
    const number = text(booked.body.number);

    await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {});
    await settle(org, id);

    const total = Number(booked.body.totalAmount);

    // Thirty days out: the policy refunds all of it.
    const cancelled = await client.bookings.cancel({ id, reason: 'Visa refused' });

    expect(cancelled).toMatchObject({ status: 'cancelled', refundDue: total });
    expect((await asTraveller(me, 'GET', `/me/bookings/${number}`)).body).toMatchObject({
      status: 'cancelled',
      toPay: 0,
      refundDue: total,
    });

    const [payment] = (await client.bookings.get({ id })).payments;

    await client.payments.refund({ paymentId: payment?.id ?? '', reason: 'Cancelled in time' });

    expect((await asTraveller(me, 'GET', `/me/bookings/${number}`)).body).toMatchObject({
      status: 'cancelled',
      refundedAmount: total,
      refundDue: 0,
    });
  });
});
