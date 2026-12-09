import { ORPCError } from '@orpc/client';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  type Client,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
} from '#/test/helpers.ts';

type Mode = 'per_person' | 'per_group' | 'on_request';

/** A one-day tour with everything but a price, its itinerary published. */
const tourPriced = async (
  client: Client,
  pricingMode: Mode,
  scheduling: 'scheduled' | 'on_request' = 'scheduled',
) => {
  const tour = await client.tours.create({
    name: 'Terelj day',
    durationDays: 1,
    currency: 'MNT',
    market: 'domestic',
    description: 'A day in the park.',
    pricingMode,
    scheduling,
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Terelj' }] });
  await client.itineraries.publish({ id: draft.id });

  return tour;
};

const openOn = async (client: Client, tourId: string, capacity = 12) => {
  const departure = await client.departures.create({
    tourId,
    startDate: daysFromNow(30),
    capacity,
  });

  await client.departures.open({ id: departure.id });

  return departure;
};

describe('per-group pricing', () => {
  it('prices the whole group once, by the largest group size it reaches', async () => {
    const client = clientAs(newOrg());
    const tour = await tourPriced(client, 'per_group');

    await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 2_000_000 });
    await client.prices.create({
      tourId: tour.id,
      passengerType: 'adult',
      amount: 3_000_000,
      minPassengers: 5,
      singleSupplement: 100_000,
    });
    await client.tours.setStatus({ id: tour.id, status: 'published' });

    const departure = await openOn(client, tour.id);

    const small = await client.prices.quote({
      departureId: departure.id,
      passengers: [...people(2), ...people(1, 'child')],
    });

    expect(small).toMatchObject({
      pricingMode: 'per_group',
      total: 2_000_000,
      lines: [{ passengerType: 'group', quantity: 1, unitPrice: 2_000_000, amount: 2_000_000 }],
    });

    const large = await client.prices.quote({
      departureId: departure.id,
      passengers: [...people(5), { passengerType: 'adult', roomType: 'single' }],
    });

    expect(large.total).toBe(3_100_000);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    expect(booking).toMatchObject({ totalAmount: 2_000_000 });
  });

  it('keeps pricing per person, as before, and says so on the quote', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    await expect(
      client.prices.quote({ departureId: departure.id, passengers: people(2) }),
    ).resolves.toMatchObject({ pricingMode: 'per_person', total: 2_000_000 });
  });
});

describe('a price list that fits the pricing mode', () => {
  it('refuses a passenger-type price per group, and any price on request', async () => {
    const client = clientAs(newOrg());
    const group = await tourPriced(client, 'per_group');
    const asked = await tourPriced(client, 'on_request');

    await expect(
      client.prices.create({ tourId: group.id, passengerType: 'child', amount: 1 }),
    ).rejects.toThrow('A per-group tour has one price for the whole group');
    await expect(
      client.prices.create({ tourId: asked.id, passengerType: 'adult', amount: 1 }),
    ).rejects.toThrow('This tour is priced on request: it has no price list');
  });

  it('changes the pricing mode only while the tour has no prices', async () => {
    const client = clientAs(newOrg());
    const tour = await tourPriced(client, 'per_person');

    const price = await client.prices.create({
      tourId: tour.id,
      passengerType: 'adult',
      amount: 500_000,
    });

    await expect(client.tours.update({ id: tour.id, pricingMode: 'per_group' })).rejects.toThrow(
      "Remove the tour's prices before changing how it is priced",
    );

    await client.prices.remove({ id: price.id });

    await expect(
      client.tours.update({ id: tour.id, pricingMode: 'per_group' }),
    ).resolves.toMatchObject({ pricingMode: 'per_group' });
  });
});

const SCHEDULINGS = ['scheduled', 'on_request'] as const;
const MODES = ['per_person', 'per_group', 'on_request'] as const;

/** What a group of two adults and a child pays, by pricing mode, with the prices set below. */
const EXPECTED: Record<Mode, number | 'PRICE_ON_REQUEST'> = {
  per_person: 2 * 400_000 + 250_000,
  per_group: 900_000,
  on_request: 'PRICE_ON_REQUEST',
};

/** The code a refusal carries for a caller to act on. */
const codeOf = (error: unknown) =>
  (error instanceof ORPCError
    ? z.object({ code: z.string() }).safeParse(error.data).data?.code
    : undefined) ?? 'error';

const priceFor = async (client: Client, tourId: string, mode: Mode) => {
  if (mode === 'per_person') {
    await client.prices.create({ tourId, passengerType: 'adult', amount: 400_000 });
    await client.prices.create({ tourId, passengerType: 'child', amount: 250_000 });
  }

  if (mode === 'per_group') {
    await client.prices.create({ tourId, passengerType: 'adult', amount: 900_000 });
  }
};

describe('scheduling and pricing mode, every combination', () => {
  it('needs a price to publish only where the pricing mode has a price list', async () => {
    const client = clientAs(newOrg());

    const outcomes = await Promise.all(
      SCHEDULINGS.flatMap((scheduling) =>
        MODES.map(async (mode) => {
          const tour = await tourPriced(client, mode, scheduling);

          const unpriced = await client.tours.setStatus({ id: tour.id, status: 'published' }).then(
            (saved) => saved.status,
            () => 'refused',
          );

          return `${scheduling} ${mode}: ${unpriced}`;
        }),
      ),
    );

    expect(outcomes).toEqual([
      'scheduled per_person: refused',
      'scheduled per_group: refused',
      'scheduled on_request: published',
      'on_request per_person: refused',
      'on_request per_group: refused',
      'on_request on_request: published',
    ]);
  });

  it('prices by the pricing mode alone, whether the tour is scheduled or runs on request', async () => {
    const client = clientAs(newOrg());

    const quotes = await Promise.all(
      SCHEDULINGS.flatMap((scheduling) =>
        MODES.map(async (mode) => {
          const tour = await tourPriced(client, mode, scheduling);

          await priceFor(client, tour.id, mode);
          await client.tours.setStatus({ id: tour.id, status: 'published' });

          // A group that asks for an on-request tour still travels on a departure of its own.
          const departure = await openOn(client, tour.id);

          const paid = await client.prices
            .quote({
              departureId: departure.id,
              passengers: [...people(2), ...people(1, 'child')],
            })
            .then((quote) => quote.total, codeOf);

          return { scheduling, mode, paid };
        }),
      ),
    );

    expect(quotes).toEqual(
      SCHEDULINGS.flatMap((scheduling) =>
        MODES.map((mode) => ({ scheduling, mode, paid: EXPECTED[mode] })),
      ),
    );
  });
});

describe('a tour priced on request', () => {
  it('publishes without a price whether it is scheduled or runs on request', async () => {
    const client = clientAs(newOrg());

    for (const scheduling of ['scheduled', 'on_request'] as const) {
      const tour = await tourPriced(client, 'on_request', scheduling);

      await expect(
        client.tours.setStatus({ id: tour.id, status: 'published' }),
      ).resolves.toMatchObject({ status: 'published', scheduling, pricingMode: 'on_request' });
    }

    // Running on request doesn't free a tour priced per person from its price.
    const perPerson = await tourPriced(client, 'per_person', 'on_request');

    await expect(client.tours.setStatus({ id: perPerson.id, status: 'published' })).rejects.toThrow(
      'To publish, the tour needs an adult price',
    );
  });

  it('refuses quoting and booking it here, with a code the caller can act on', async () => {
    const client = clientAs(newOrg());
    const tour = await tourPriced(client, 'on_request');

    await client.tours.setStatus({ id: tour.id, status: 'published' });

    const departure = await openOn(client, tour.id);
    const refused = { code: 'CONFLICT', data: { code: 'PRICE_ON_REQUEST' } };

    await expect(
      client.prices.quote({ departureId: departure.id, passengers: people(2) }),
    ).rejects.toMatchObject(refused);
    await expect(
      client.bookings.create({ departureId: departure.id, passengers: people(2) }),
    ).rejects.toMatchObject(refused);
  });
});

describe('a published tour keeps its price', () => {
  it('refuses turning off or removing the last active adult price', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);
    const rules = await client.prices.list({ tourId: tour.id });
    const [first, second] = rules.filter((rule) => rule.passengerType === 'adult');
    const child = rules.find((rule) => rule.passengerType === 'child');

    await expect(
      client.prices.update({ id: first?.id ?? '', active: false }),
    ).resolves.toMatchObject({ active: false });
    await expect(client.prices.update({ id: second?.id ?? '', active: false })).rejects.toThrow(
      'A published tour must keep an adult price',
    );
    await expect(client.prices.remove({ id: second?.id ?? '' })).rejects.toThrow(
      'A published tour must keep an adult price',
    );
    await expect(client.prices.remove({ id: child?.id ?? '' })).resolves.toMatchObject({
      id: child?.id,
    });
    expect(
      (await client.prices.list({ tourId: tour.id })).filter((rule) => rule.active),
    ).toMatchObject([{ id: second?.id }]);
  });

  it('lets a draft tour lose every price', async () => {
    const client = clientAs(newOrg());
    const tour = await tourPriced(client, 'per_person');

    const price = await client.prices.create({
      tourId: tour.id,
      passengerType: 'adult',
      amount: 1,
    });

    await expect(client.prices.remove({ id: price.id })).resolves.toMatchObject({ id: price.id });
  });
});

describe('unpublishing a tour', () => {
  it('waits for its departures on sale or running, but not for a draft one', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);

    await expect(client.tours.setStatus({ id: tour.id, status: 'draft' })).rejects.toThrow(
      `Complete or cancel its active departures before unpublishing the tour: ${departure.code}`,
    );

    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });
    await client.departures.create({ tourId: tour.id, startDate: daysFromNow(60), capacity: 8 });

    await expect(client.tours.setStatus({ id: tour.id, status: 'draft' })).resolves.toMatchObject({
      status: 'draft',
    });
  });
});

describe('who may change prices and modes', () => {
  it('needs the price permission, and sees nothing of another organisation', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const [rule] = await client.prices.list({ tourId: tour.id });

    const noPrices = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.priceManage),
    );

    await expect(noPrices.prices.remove({ id: rule?.id ?? '' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(org, [PERMISSIONS.view]).tours.update({ id: tour.id, pricingMode: 'per_group' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const stranger = clientAs(newOrg());

    await expect(
      stranger.prices.quote({ departureId: departure.id, passengers: people(1) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(stranger.prices.remove({ id: rule?.id ?? '' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
