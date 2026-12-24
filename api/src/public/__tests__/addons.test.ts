import { describe, expect, it } from 'vite-plus/test';
import { shop, text, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

describe('add-ons on the website', () => {
  it('words an add-on in the language asked, falling back field by field', async () => {
    const { client, tour, key } = await shop();

    await client.addons.create({
      tourId: tour.id,
      name: 'Морь унах',
      description: 'Нэг цаг.',
      price: 80_000,
      translations: { en: { name: 'Horse ride', description: '' } },
    });

    const addons = async (query: string) =>
      (await call(key, 'GET', `/tours/${tour.id}${query}`)).body.addons;

    expect(await addons('?language=en')).toMatchObject([
      { name: 'Horse ride', description: 'Нэг цаг.' },
    ]);
    expect(await addons('?language=mn')).toMatchObject([{ name: 'Морь унах' }]);
  });

  it('lists the add-ons on sale and books them with the passengers', async () => {
    const { client, tour, departure, key } = await shop();

    const excursion = await client.addons.create({
      tourId: tour.id,
      name: 'Camel ride',
      price: 80_000,
      dayNumber: 2,
    });

    const off = await client.addons.create({ tourId: tour.id, name: 'Old', price: 1 });

    await client.addons.update({ id: off.id, active: false });

    const shown = await call(key, 'GET', `/tours/${tour.id}`);

    expect(shown.body.addons).toEqual([
      {
        id: excursion.id,
        name: 'Camel ride',
        description: '',
        unit: 'per_passenger',
        price: 80_000,
        maxQuantity: null,
        dayNumber: 2,
      },
    ]);

    const booked = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      contactName: 'Bat',
      contactEmail: 'bat@example.mn',
      passengers: [{ firstName: 'Bat' }, { firstName: 'Od' }],
      addons: [{ addonId: excursion.id, passengerIndex: 1 }],
    });

    expect(booked.status).toBe(200);
    expect(booked.body.totalAmount).toBe(2_080_000);

    const found = await call(key, 'POST', '/bookings/find', {
      number: text(booked.body.number),
      email: 'bat@example.mn',
    });

    expect(found.body.addons).toMatchObject([{ name: 'Camel ride', unitPrice: 80_000 }]);
    expect(
      (
        await call(key, 'POST', '/bookings', {
          departureId: departure.id,
          passengers: [{ firstName: 'Bat' }],
          addons: [{ addonId: off.id }],
        })
      ).status,
    ).toBe(409);
  });
});
