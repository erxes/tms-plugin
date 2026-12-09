import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { channelOnPortal, shop, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

/** A published, listed one-day tour in this pricing mode, with an open departure. */
const listed = async (pricingMode: 'per_group' | 'on_request') => {
  const org = newOrg();
  const client = clientAs(org);

  const tour = await client.tours.create({
    name: 'Terelj day',
    durationDays: 1,
    currency: 'MNT',
    market: 'inbound',
    description: 'A day in the park.',
    pricingMode,
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Terelj' }] });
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

  const { channel, key } = await channelOnPortal(org, client, `Website ${pricingMode}`);

  await client.listings.save({ channelId: channel.id, tourId: tour.id });

  return { tour, departure, key };
};

describe('pricing modes on the portal API', () => {
  it('shows how a tour is priced, and keeps the retired type for existing websites', async () => {
    const { tour, key } = await shop(10);

    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      pricingMode: 'per_person',
      scheduling: 'scheduled',
      market: 'domestic',
      tourType: '',
    });
  });

  it('quotes one price for the whole group', async () => {
    const { departure, key } = await listed('per_group');

    const quote = await call(key, 'POST', '/quotes', {
      departureId: departure.id,
      passengers: [
        { passengerType: 'adult' },
        { passengerType: 'adult' },
        { passengerType: 'child' },
      ],
    });

    expect(quote).toMatchObject({
      status: 200,
      body: { pricingMode: 'per_group', total: 2_500_000, currency: 'MNT' },
    });
  });

  it('refuses a quote for a tour priced on request', async () => {
    const { tour, departure, key } = await listed('on_request');

    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      pricingMode: 'on_request',
    });

    const quote = await call(key, 'POST', '/quotes', {
      departureId: departure.id,
      passengers: [{ passengerType: 'adult' }],
    });

    expect(quote.status).toBe(409);
    expect(JSON.stringify(quote.body)).toContain('PRICE_ON_REQUEST');
  });
});
