import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import type { Client } from '#/test/helpers.ts';
import { daysFromNow } from '#/test/helpers.ts';
import { addFile } from '#/test/fake-files.ts';
import { shop, text, usePortalApi } from './portal.ts';

// What a website reads to show its catalogue: prices from the pricing engine, next departures,
// filters over the published tours, facets, departure states and the channel's settings.

const { call, book } = usePortalApi();

type Body = Record<string, unknown>;

const isBody = (value: unknown): value is Body => typeof value === 'object' && value !== null;

const listOf = (value: unknown): Body[] => (Array.isArray(value) ? value.filter(isBody) : []);

const items = (body: Body) => listOf(body.items);

const named = (body: Body, name: string) => items(body).find((item) => item.name === name);

/** A published tour on the channel, its words and pricing as given, with departures. */
const tourOn = async (
  client: Client,
  channelId: string,
  fields: Partial<Parameters<Client['tours']['create']>[0]>,
  { prices = [] as { amount: number; minPassengers?: number }[], starts = [] as number[] } = {},
) => {
  const tour = await client.tours.create({
    code: `C${randomUUID().slice(0, 6)}`,
    name: 'A tour',
    durationDays: 3,
    market: 'inbound',
    currency: 'MNT',
    description: 'A synthetic tour for the catalogue tests.',
    ...fields,
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({
    id: draft.id,
    days: Array.from({ length: tour.durationDays }, (_, index) => ({
      dayNumber: index + 1,
      title: `Day ${index + 1}`,
    })),
  });
  await client.itineraries.publish({ id: draft.id });

  for (const price of prices) {
    await client.prices.create({ tourId: tour.id, passengerType: 'adult', ...price });
  }

  await client.tours.setStatus({ id: tour.id, status: 'published' });
  await client.listings.save({ channelId, tourId: tour.id });

  const departures = [];

  for (const start of starts) {
    const departure = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(start),
      capacity: 4,
    });

    await client.departures.open({ id: departure.id });
    departures.push(departure);
  }

  return { tour, departures };
};

describe('prices and departures in the catalogue', () => {
  it('starts each tour at the price the pricing engine gives its smallest group', async () => {
    const site = await shop();
    const { client, channel, key } = site;

    await tourOn(
      client,
      channel.id,
      { name: 'Per group', pricingMode: 'per_group' },
      {
        prices: [{ amount: 5_000_000 }],
        starts: [20],
      },
    );
    await tourOn(client, channel.id, {
      name: 'On request',
      pricingMode: 'on_request',
      scheduling: 'on_request',
    });
    await tourOn(
      client,
      channel.id,
      { name: 'Group of four', minGroupSize: 4 },
      {
        prices: [{ amount: 800_000 }, { amount: 700_000, minPassengers: 4 }],
        starts: [25],
      },
    );

    const listed = (await call(key, 'GET', '/tours?language=en')).body;

    // The 900,000 tier needs five travellers: a lone traveller pays 1,000,000.
    expect(named(listed, 'Gobi in three days')?.fromPrice).toEqual({
      amount: 1_000_000,
      currency: 'MNT',
      per: 'person',
    });
    expect(named(listed, 'Per group')?.fromPrice).toEqual({
      amount: 5_000_000,
      currency: 'MNT',
      per: 'group',
    });
    expect(named(listed, 'On request')?.fromPrice).toBeNull();
    expect(named(listed, 'Group of four')?.fromPrice).toMatchObject({ amount: 700_000 });
    expect(listed.total).toBe(4);
  });

  it('names the soonest departure with seats, after a full one', async () => {
    const site = await shop();
    const { client, key, tour, departure } = site;

    const later = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(60),
      capacity: 4,
    });

    await client.departures.open({ id: later.id });
    // The first departure fills up.
    await book(key, departure.id, 10);

    const listed = (await call(key, 'GET', '/tours')).body;
    const [gobi] = items(listed);

    expect(gobi?.nextDeparture).toMatchObject({ id: later.id, availableSeats: 4, soldOut: false });
    expect(gobi?.departuresWithSeats).toBe(1);
  });

  it('lists departures with their tour’s name in the language asked, their price and state', async () => {
    const { client, key, tour, departure } = await shop();

    const closed = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(90),
      capacity: 4,
    });

    await client.departures.open({ id: closed.id });
    await client.departures.close({ id: closed.id });
    await client.tourContent.saveTranslation({ tourId: tour.id, language: 'en', name: 'The Gobi' });
    await client.tours.publishChanges({ id: tour.id });

    const onSale = items(
      (await call(key, 'GET', `/departures?tourId=${tour.id}&language=en`)).body,
    );

    const all = items((await call(key, 'GET', `/departures?tourId=${tour.id}&closed=true`)).body);

    expect(onSale).toEqual([
      expect.objectContaining({
        id: departure.id,
        tourName: 'The Gobi',
        state: 'available',
        fromPrice: { amount: 1_000_000, currency: 'MNT', per: 'person' },
      }),
    ]);
    expect(all.map((one) => [one.id, one.state, one.fromPrice])).toEqual([
      [departure.id, 'available', expect.objectContaining({ amount: 1_000_000 })],
      [closed.id, 'closed', null],
    ]);
  });
});

/** A website with two more tours: different places, kinds, markets and lengths. */
const catalogue = async () => {
  const site = await shop();
  const { client, channel } = site;

  await tourOn(
    client,
    channel.id,
    {
      name: 'Khuvsgul lake',
      destinations: ['Khuvsgul', 'Murun'],
      category: 'Nature',
      market: 'domestic',
      durationDays: 5,
      summary: 'Reindeer herders by the lake',
    },
    { prices: [{ amount: 2_000_000 }], starts: [40] },
  );
  await tourOn(
    client,
    channel.id,
    {
      name: 'Altai eagles',
      destinations: ['Bayan-Ulgii'],
      category: 'Culture',
      market: 'inbound',
      durationDays: 8,
    },
    { prices: [{ amount: 3_000_000 }], starts: [70] },
  );

  return site;
};

describe('filters and facets', () => {
  it('filters by destination, category, market, length, month, availability and words', async () => {
    const { key } = await catalogue();

    const names = async (query: string) =>
      items((await call(key, 'GET', `/tours?${query}`)).body).map((item) => item.name);

    const month = daysFromNow(40).slice(0, 7);

    expect(await names('destination=Khuvsgul')).toEqual(['Khuvsgul lake']);
    expect(await names('category=Culture')).toEqual(['Altai eagles']);
    expect(await names('market=domestic')).toEqual(
      expect.arrayContaining(['Khuvsgul lake', 'Gobi in three days']),
    );
    expect(await names('minDays=6')).toEqual(['Altai eagles']);
    expect(await names('maxDays=3')).toEqual(['Gobi in three days']);
    expect(await names(`month=${month}`)).toContain('Khuvsgul lake');
    expect(await names(`month=${month}`)).not.toContain('Altai eagles');
    expect(await names('search=reindeer')).toEqual(['Khuvsgul lake']);
    expect(await names('available=true')).toHaveLength(3);
    expect((await call(key, 'GET', '/tours?destination=Khuvsgul')).body.total).toBe(1);
    expect((await call(key, 'GET', '/tours?month=2026-13')).status).toBe(400);
  });

  it('pages filtered tours by cursor, with the total of all that match', async () => {
    const { key } = await catalogue();
    const first = (await call(key, 'GET', '/tours?limit=2')).body;
    const second = (await call(key, 'GET', `/tours?limit=2&cursor=${text(first.nextCursor)}`)).body;

    expect([items(first).length, items(second).length, first.total, second.total]).toEqual([
      2, 1, 3, 3,
    ]);
  });

  it('counts the facets of this channel’s tours only', async () => {
    const { key } = await catalogue();
    const other = await shop();
    const facets = (await call(key, 'GET', '/tours/facets')).body;

    expect(facets.total).toBe(3);
    expect(facets.destinations).toEqual(
      expect.arrayContaining([
        { value: 'Khuvsgul', label: 'Khuvsgul', count: 1, picture: null, description: '' },
        { value: 'Bayan-Ulgii', label: 'Bayan-Ulgii', count: 1, picture: null, description: '' },
      ]),
    );
    expect(facets.categories).toEqual([
      { value: 'Culture', label: 'Culture', count: 1 },
      { value: 'Nature', label: 'Nature', count: 1 },
    ]);
    expect(facets.markets).toEqual([
      { value: 'domestic', count: 2 },
      { value: 'inbound', count: 1 },
    ]);
    expect(facets.durationDays).toEqual({ min: 3, max: 8 });
    expect(listOf(facets.months).map((month) => month.value)).toEqual(
      [
        ...new Set(
          [daysFromNow(30), daysFromNow(40), daysFromNow(70)].map((day) => day.slice(0, 7)),
        ),
      ].toSorted(),
    );
    expect((await call(other.key, 'GET', '/tours/facets')).body.total).toBe(1);
  });
});

describe('published words', () => {
  it('searches and filters what is published, never an edit still waiting', async () => {
    const { key, client, tour } = await shop();

    await client.tours.update({
      id: tour.id,
      name: 'Unpublished name',
      destinations: ['Draft place'],
    });

    const names = async (query: string) =>
      items((await call(key, 'GET', `/tours?${query}`)).body).map((item) => item.name);

    expect(await names('search=Unpublished')).toEqual([]);
    expect(await names('destination=Draft%20place')).toEqual([]);
    expect(await names('search=Gobi')).toEqual(['Gobi in three days']);
  });
});

describe('destination pictures', () => {
  it('shows each destination with the cover of its newest tour that has one', async () => {
    const { key, client, org, tour } = await shop();

    await client.tours.update({ id: tour.id, destinations: ['Gobi'] });
    await client.media.add({ tourId: tour.id, fileId: addFile(org).id, altMn: 'Манхан' });
    await client.tours.publishChanges({ id: tour.id });

    const facets = (await call(key, 'GET', '/tours/facets')).body;

    const [gobi, ...others] = listOf(facets.destinations);

    expect(others).toEqual([]);
    expect([gobi?.value, gobi?.count]).toEqual(['Gobi', 1]);
    expect(String(gobi?.picture)).toContain(`/public/images/${org}/${tour.id}/`);
  });
});

describe('the channel’s settings', () => {
  it('gives the website the channel’s name, time zone, today and how it books', async () => {
    const { key, client, tour } = await shop();

    const terms = {
      depositKind: 'percent' as const,
      deposit: 30,
      balanceDaysBefore: 14,
      installments: 0,
    };

    await client.settings.update({ paymentTerms: terms });

    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      paymentTerms: terms,
    });
    expect((await call(key, 'GET', '/site')).body).toEqual({
      channelName: 'Website',
      timezone: 'UTC',
      today: new Date().toISOString().slice(0, 10),
      contentLanguage: 'mn',
      booksOnline: true,
      takesEnquiries: false,
      infantsTakeSeats: true,
      travellerDetails: [],
      holdMinutes: 30,
    });
  });
});

describe('isolation', () => {
  it('never shows one company’s tours, facets or departures to another', async () => {
    const mine = await shop();
    const theirs = await shop();

    await mine.client.tours.update({ id: mine.tour.id, destinations: ['Gobi'] });

    expect((await call(theirs.key, 'GET', `/tours/${mine.tour.id}`)).status).toBe(404);
    expect(
      items((await call(theirs.key, 'GET', `/departures?tourId=${mine.tour.id}`)).body),
    ).toEqual([]);
    expect(items((await call(theirs.key, 'GET', '/tours?destination=Gobi')).body)).toEqual([]);
  });
});
