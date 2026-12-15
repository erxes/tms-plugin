import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { type Client, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

/** A departure of the three-day tour with a per-passenger excursion on day 2 and a per-booking transfer. */
const withAddons = async (client: Client) => {
  const { tour, departure } = await openDeparture(client);

  const excursion = await client.addons.create({
    tourId: tour.id,
    name: 'Camel ride',
    price: 80_000,
    dayNumber: 2,
    maxQuantity: 1,
  });

  const transfer = await client.addons.create({
    tourId: tour.id,
    name: 'Airport transfer',
    unit: 'per_booking',
    price: 50_000,
    position: 1,
  });

  return { tour, departure, excursion, transfer };
};

const sumOf = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

describe('add-on catalogue', () => {
  it("keeps a tour's add-ons in order, changes them, and lists only those on sale when asked", async () => {
    const client = clientAs(newOrg());
    const { tour, excursion, transfer } = await withAddons(client);

    expect((await client.addons.list({ tourId: tour.id })).map((addon) => addon.name)).toEqual([
      'Camel ride',
      'Airport transfer',
    ]);

    await client.addons.update({ id: excursion.id, active: false, price: 90_000 });

    const onSale = await client.addons.list({ tourId: tour.id, active: true });

    expect(onSale.map((addon) => addon.id)).toEqual([transfer.id]);
    expect(await client.addons.remove({ id: excursion.id })).toEqual({ id: excursion.id });
    expect(await client.addons.list({ tourId: tour.id })).toHaveLength(1);
  });

  it('refuses an excursion on a day the tour does not have, and other organisations see nothing', async () => {
    const client = clientAs(newOrg());
    const { tour } = await withAddons(client);

    await expect(
      client.addons.create({ tourId: tour.id, name: 'Lake day', price: 1, dayNumber: 4 }),
    ).rejects.toThrow('The tour has 3 days');
    expect(await clientAs(newOrg()).addons.list({ tourId: tour.id })).toEqual([]);
  });

  it('returns one add-on as the list does, not found in another organisation, with view', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, excursion } = await withAddons(client);
    const [listed] = await client.addons.list({ tourId: tour.id });

    expect(await client.addons.get({ id: excursion.id })).toEqual(listed);
    await expect(clientAs(newOrg()).addons.get({ id: excursion.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clientAs(org, []).addons.get({ id: excursion.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('needs tour manage to change the catalogue and booking manage to change a booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure, transfer } = await withAddons(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.bookingView]);

    await expect(viewer.addons.create({ tourId: tour.id, name: 'Map', price: 1 })).rejects.toThrow(
      /permission/,
    );
    await expect(
      viewer.bookingAddons.add({ bookingId: booking.id, addonId: transfer.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('add-ons on bookings', () => {
  it('adds them to the total, the schedule and the invoice lines, and takes them off again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, excursion, transfer } = await withAddons(client);

    const created = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    const [first] = (await client.bookings.get({ id: created.id })).passengers;

    await client.bookingAddons.add({
      bookingId: created.id,
      addonId: excursion.id,
      passengerId: first?.id ?? null,
    });

    const taken = await client.bookingAddons.add({ bookingId: created.id, addonId: transfer.id });
    const booking = await client.bookings.get({ id: created.id });

    expect(booking.totalAmount).toBe(2_000_000 + 80_000 + 50_000);
    expect(booking.addons.map((addon) => [addon.name, addon.unitPrice, addon.dayNumber])).toEqual([
      ['Camel ride', 80_000, 2],
      ['Airport transfer', 50_000, null],
    ]);
    expect(sumOf(booking.schedule.map((due) => due.amount))).toBe(booking.totalAmount);

    await client.payments.request({ bookingId: booking.id, amount: booking.totalAmount });

    const [invoice] = coreInvoices(org);

    expect(invoice?.lines.map((line) => line.amount)).toEqual([2_000_000, 80_000, 50_000]);
    expect(invoice?.lines[1]?.name).toBe(`Camel ride · ${booking.number}`);

    await client.bookingAddons.remove({ id: taken.id });

    expect((await client.bookings.get({ id: booking.id })).totalAmount).toBe(2_080_000);
  });

  it('splits a part payment over the tour and its add-ons in proportion', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, transfer } = await withAddons(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
      addons: [{ addonId: transfer.id }],
    });

    await client.payments.request({ bookingId: booking.id, amount: 105_000 });

    expect(coreInvoices(org)[0]?.lines.map((line) => line.amount)).toEqual([100_000, 5000]);
  });

  it('takes add-ons chosen with a new booking, by passenger, and refuses what does not fit', async () => {
    const client = clientAs(newOrg());
    const { departure, excursion, transfer } = await withAddons(client);

    const book = (addons: { addonId: string; quantity?: number; passengerIndex?: number }[]) =>
      client.bookings.create({ departureId: departure.id, passengers: people(2), addons });

    const booking = await book([
      { addonId: excursion.id, passengerIndex: 1 },
      { addonId: transfer.id, quantity: 2 },
    ]);

    const detail = await client.bookings.get({ id: booking.id });

    expect(booking.totalAmount).toBe(2_000_000 + 80_000 + 100_000);
    expect(detail.addons.find((addon) => addon.addonId === excursion.id)?.passengerId).toBe(
      detail.passengers[1]?.id,
    );
    await expect(book([{ addonId: excursion.id }])).rejects.toThrow('Choose the passenger');
    await expect(book([{ addonId: excursion.id, passengerIndex: 0, quantity: 2 }])).rejects.toThrow(
      'At most 1',
    );
    await expect(book([{ addonId: transfer.id, passengerIndex: 0 }])).rejects.toThrow(
      'for the whole booking',
    );
  });

  it('shows who takes each add-on on the manifest, with counts per departure', async () => {
    const client = clientAs(newOrg());
    const { departure, excursion, transfer } = await withAddons(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
      addons: [
        { addonId: excursion.id, passengerIndex: 0 },
        { addonId: excursion.id, passengerIndex: 1 },
        { addonId: transfer.id },
      ],
    });

    await client.bookings.confirm({ id: booking.id });

    const { passengers } = await client.operations.manifest({ departureId: departure.id });

    expect(passengers.map((passenger) => passenger.addons)).toEqual([
      [{ name: 'Camel ride', quantity: 1, dayNumber: 2 }],
      [{ name: 'Camel ride', quantity: 1, dayNumber: 2 }],
    ]);
    expect(await client.addons.summary({ departureId: departure.id })).toEqual([
      {
        addonId: excursion.id,
        name: 'Camel ride',
        unit: 'per_passenger',
        dayNumber: 2,
        bookings: 1,
        passengers: 2,
        quantity: 2,
      },
      {
        addonId: transfer.id,
        name: 'Airport transfer',
        unit: 'per_booking',
        dayNumber: null,
        bookings: 1,
        passengers: 0,
        quantity: 1,
      },
    ]);
    await expect(client.addons.remove({ id: excursion.id })).rejects.toThrow('switch it off');
  });

  it("keeps a sold add-on's price when the catalogue changes", async () => {
    const client = clientAs(newOrg());
    const { departure, transfer } = await withAddons(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
      addons: [{ addonId: transfer.id }],
    });

    await client.addons.update({ id: transfer.id, price: 70_000, name: 'Transfer' });
    await client.passengers.add({ bookingId: booking.id, firstName: 'Od' });

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.totalAmount).toBe(2_000_000 + 50_000);
    expect(detail.addons[0]?.name).toBe('Airport transfer');
  });
});
