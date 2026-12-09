import { describe, expect, it } from 'vite-plus/test';
import { serveApi } from '#/test/core-http.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
} from '#/test/helpers.ts';

serveApi();

// Seats, prices and deposits are three separate counts (docs/architecture.md, Payment terms):
// - seats: passengers who take one (an infant only when the organisation seats infants);
// - price: each passenger by their fare (per person), or the whole group once (per group);
// - a per-passenger deposit: the amount times every passenger on the booking, infants too,
//   never more than the total. A percent deposit is a share of the total.

const perPassenger = (deposit: number) => ({
  depositKind: 'per_passenger' as const,
  deposit,
  balanceDaysBefore: 14,
  installments: 0,
});

const twoAndABaby = [
  ...people(2),
  { firstName: 'Anu', passengerType: 'infant' as const, travellerOnly: true },
];

const dues = async (client: Client, id: string) =>
  (await client.bookings.get({ id })).schedule.map(({ kind, amount }) => ({ kind, amount }));

const held = async (client: Client, departureId: string) =>
  (await client.departures.get({ id: departureId })).heldSeats;

/** A per-person tour with an infant fare, its terms a deposit per passenger. */
const perPersonTour = async (client: Client) => {
  const { tour, departure } = await openDeparture(client, 10);

  await client.prices.create({ tourId: tour.id, passengerType: 'infant', amount: 100_000 });
  await client.settings.update({ paymentTerms: perPassenger(100_000) });

  return departure;
};

/** A per-group tour at 2,000,000 for the group, published, with a departure in 30 days. */
const perGroupDeparture = async (client: Client) => {
  const tour = await client.tours.create({
    name: 'Terelj day',
    durationDays: 1,
    currency: 'MNT',
    market: 'domestic',
    description: 'A day in the park.',
    pricingMode: 'per_group',
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Terelj' }] });
  await client.itineraries.publish({ id: draft.id });
  await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 2_000_000 });
  await client.tours.setStatus({ id: tour.id, status: 'published' });

  const departure = await client.departures.create({
    tourId: tour.id,
    startDate: daysFromNow(30),
    capacity: 12,
  });

  await client.departures.open({ id: departure.id });

  return departure;
};

describe('a deposit per passenger', () => {
  it('counts an infant who takes no seat, though the infant holds no seat', async () => {
    const client = clientAs(newOrg());
    const departure = await perPersonTour(client);

    await client.settings.update({ infantsTakeSeats: false });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: twoAndABaby,
    });

    expect(await held(client, departure.id)).toBe(2);
    expect(booking.totalAmount).toBe(2_100_000);
    expect(await dues(client, booking.id)).toEqual([
      { kind: 'deposit', amount: 300_000 },
      { kind: 'balance', amount: 1_800_000 },
    ]);
  });

  it('is the same when the infant takes a seat: only the seats change', async () => {
    const client = clientAs(newOrg());
    const departure = await perPersonTour(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: twoAndABaby,
    });

    expect(await held(client, departure.id)).toBe(3);
    expect(booking.totalAmount).toBe(2_100_000);
    expect(await dues(client, booking.id)).toEqual([
      { kind: 'deposit', amount: 300_000 },
      { kind: 'balance', amount: 1_800_000 },
    ]);
  });

  it('counts the passengers of a group priced once, and never asks more than the total', async () => {
    const client = clientAs(newOrg());
    const departure = await perGroupDeparture(client);

    await client.settings.update({ paymentTerms: perPassenger(100_000) });

    const group = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    expect(group.totalAmount).toBe(2_000_000);
    expect(await dues(client, group.id)).toEqual([
      { kind: 'deposit', amount: 300_000 },
      { kind: 'balance', amount: 1_700_000 },
    ]);

    await client.settings.update({ paymentTerms: perPassenger(1_000_000) });

    const capped = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    expect(await dues(client, capped.id)).toEqual([{ kind: 'deposit', amount: 2_000_000 }]);
  });
});

describe('a deposit in percent', () => {
  it('is a share of the total, whoever travels', async () => {
    const client = clientAs(newOrg());
    const departure = await perPersonTour(client);

    await client.settings.update({
      paymentTerms: { ...perPassenger(30), depositKind: 'percent' },
    });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: twoAndABaby,
    });

    expect(await dues(client, booking.id)).toEqual([
      { kind: 'deposit', amount: 630_000 },
      { kind: 'balance', amount: 1_470_000 },
    ]);
  });
});
