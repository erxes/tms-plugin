import { describe, expect, it } from 'vite-plus/test';
import { runLinkJob, serveApi } from '#/test/core-http.ts';
import { addCustomer, coreCustomers } from '#/test/fake-core.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
} from '#/test/helpers.ts';

serveApi();

/** The customer pays and travels; a child and a friend are names on the booking only. */
const family = [
  { firstName: 'Saraa', lastName: 'Bold', passengerType: 'adult' as const },
  {
    travellerOnly: true,
    firstName: 'Anu',
    lastName: 'Bold',
    passengerType: 'child' as const,
    documentNumber: 'E1234567',
  },
  { travellerOnly: true, passengerType: 'adult' as const },
];

const book = (client: Client, departureId: string) =>
  client.bookings.create({
    departureId,
    contactName: 'Saraa Bold',
    contactPhone: '+97699001122',
    passengers: family,
  });

const rowsOf = async (client: Client, bookingId: string) =>
  (await client.bookings.get({ id: bookingId })).passengers.map((row) => [
    row.firstName,
    row.customerId === null ? null : 'customer',
    row.travellerOnly,
  ]);

/** Ready to start: its checklist done, then started, so passengers can be checked in. */
const start = async (client: Client, departureId: string) => {
  for (const task of await client.tasks.addChecklist({ departureId })) {
    await client.tasks.update({ id: task.id, status: 'completed' });
  }

  await client.operations.markReady({ id: departureId });
  await client.departures.start({ id: departureId });
};

describe('traveller-only passengers on office bookings', () => {
  it('books one core customer and keeps the other travellers on the booking only', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);
    const customers = coreCustomers(org).length;

    const booking = await book(client, departure.id);

    expect(coreCustomers(org)).toHaveLength(customers + 1);
    await expect(rowsOf(client, booking.id)).resolves.toEqual([
      ['Saraa', 'customer', false],
      ['Anu', null, true],
      ['', null, true],
    ]);

    // Their details stay on the row; the link job makes no customer of them.
    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.passengers[1]).toMatchObject({ documentNumber: 'E1234567', takesSeat: true });
    await runLinkJob(org);
    expect(coreCustomers(org)).toHaveLength(customers + 1);

    // Named later, and one more added the same way.
    await client.passengers.update({ id: detail.passengers[2]?.id ?? '', firstName: 'Tuya' });
    await client.passengers.add({
      bookingId: booking.id,
      travellerOnly: true,
      firstName: 'Temuulen',
      passengerType: 'adult',
    });
    expect(coreCustomers(org)).toHaveLength(customers + 1);
    await expect(rowsOf(client, booking.id)).resolves.toEqual([
      ['Saraa', 'customer', false],
      ['Anu', null, true],
      ['Tuya', null, true],
      ['Temuulen', null, true],
    ]);
  });

  it('runs them like any passenger: manifest, check-in and no-show', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10, 1);
    const booking = await book(client, departure.id);

    await client.bookings.confirm({ id: booking.id });
    await start(client, departure.id);

    const { passengers } = await client.operations.manifest({ departureId: departure.id });

    // The manifest lists everyone who travels, customers or not, in its own order.
    expect(passengers.map((row) => row.firstName).toSorted((x, y) => x.localeCompare(y))).toEqual([
      '',
      'Anu',
      'Saraa',
    ]);

    const child = passengers.find((row) => row.firstName === 'Anu');
    const friend = passengers.find((row) => row.firstName === '');

    await client.operations.attendance({
      passengerIds: [child?.id ?? ''],
      attendance: 'checked_in',
    });
    await client.operations.attendance({ passengerIds: [friend?.id ?? ''], attendance: 'no_show' });

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.passengers.map((row) => row.attendance)).toEqual([
      'expected',
      'checked_in',
      'no_show',
    ]);
  });

  it('moves, cancels and reinstates a booking with them, seat for seat', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 3);

    const later = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(45),
      capacity: 3,
    });

    await client.departures.open({ id: later.id });

    const booking = await book(client, departure.id);

    await client.bookings.confirm({ id: booking.id });
    await expect(
      client.bookings.changeDeparture({ id: booking.id, departureId: later.id }),
    ).resolves.toMatchObject({ departureId: later.id });
    await expect(client.departures.get({ id: later.id })).resolves.toMatchObject({
      confirmedSeats: 3,
      availableSeats: 0,
    });

    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });
    await expect(client.departures.get({ id: later.id })).resolves.toMatchObject({
      availableSeats: 3,
    });
    await expect(client.bookings.reinstate({ id: booking.id })).resolves.toMatchObject({
      status: 'on_hold',
    });
    await expect(client.departures.get({ id: later.id })).resolves.toMatchObject({
      heldSeats: 3,
    });
    await expect(rowsOf(client, booking.id)).resolves.toEqual([
      ['Saraa', 'customer', false],
      ['Anu', null, true],
      ['', null, true],
    ]);
  });

  it('books an existing customer who does not travel, with only traveller-only passengers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);
    const buyer = addCustomer(org, { firstName: 'Oyun', primaryPhone: '+97699112200' });
    const customers = coreCustomers(org).length;

    const booking = await client.bookings.create({
      departureId: departure.id,
      customerId: buyer.id,
      passengers: [
        { travellerOnly: true, firstName: 'Anu', passengerType: 'adult' },
        { travellerOnly: true, firstName: 'Bold', passengerType: 'child' },
      ],
    });

    // The buyer pays; nobody travelling is a core customer, and nobody new is made.
    expect(booking.customerId).toBe(buyer.id);
    expect(coreCustomers(org)).toHaveLength(customers);
    await expect(rowsOf(client, booking.id)).resolves.toEqual([
      ['Anu', null, true],
      ['Bold', null, true],
    ]);

    // It confirms, takes a payment and cancels like any booking.
    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
      customerId: buyer.id,
    });
    await expect(
      client.payments.request({ bookingId: booking.id, amount: 100_000 }),
    ).resolves.toMatchObject({ amount: 100_000 });
    await expect(
      client.bookings.cancel({ id: booking.id, reason: 'Changed plans' }),
    ).resolves.toMatchObject({ status: 'cancelled' });
    expect(coreCustomers(org)).toHaveLength(customers);
  });

  it('needs a customer who pays: a contact, a picked customer or a passenger who is one', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    await expect(
      client.bookings.create({
        departureId: departure.id,
        passengers: [{ travellerOnly: true, firstName: 'Anu' }],
      }),
    ).rejects.toThrow('A booking needs a customer who pays');
  });

  it('keeps bookings made the old way: every passenger is a core customer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);
    const customers = coreCustomers(org).length;

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2).map((person, index) => ({ ...person, phone: `+9769900000${index}` })),
    });

    expect(coreCustomers(org)).toHaveLength(customers + 2);

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.passengers.map((row) => [row.travellerOnly, row.takesSeat])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(detail.passengers.every((row) => row.customerId !== null)).toBe(true);
  });
});
