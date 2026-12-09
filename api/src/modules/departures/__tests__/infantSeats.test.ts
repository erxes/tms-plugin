import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { serveApi } from '#/test/core-http.ts';
import { type Client, clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

serveApi();

const two = [
  { firstName: 'Saraa', phone: '+97699001100', passengerType: 'adult' as const },
  { firstName: 'Bold', phone: '+97699001101', passengerType: 'adult' as const },
];

const baby = { travellerOnly: true, firstName: 'Anu', passengerType: 'infant' as const };

/** A tour with an infant fare, so infants price as their own rule says. */
const withInfants = async (client: Client, capacity: number) => {
  const { tour, departure } = await openDeparture(client, capacity);

  await client.prices.create({ tourId: tour.id, passengerType: 'infant', amount: 100_000 });

  return { tour, departure };
};

const seats = async (client: Client, departureId: string) => {
  const departure = await client.departures.get({ id: departureId });

  return [departure.confirmedSeats, departure.heldSeats, departure.availableSeats];
};

describe('infant seats', () => {
  it('gives infants a seat by default, as before', async () => {
    const client = clientAs(newOrg());
    const { departure } = await withInfants(client, 2);

    await expect(
      client.bookings.create({ departureId: departure.id, passengers: [...two, baby] }),
    ).rejects.toThrow('Only 2 seats are left');
  });

  it('seats no infant once the organisation says so, and still counts, lists and prices them', async () => {
    const client = clientAs(newOrg());
    const { departure } = await withInfants(client, 2);

    await client.settings.update({ infantsTakeSeats: false });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [...two, baby],
    });

    await expect(seats(client, departure.id)).resolves.toEqual([0, 2, 0]);

    // Confirming counts again, in the API and in the database's own seat check.
    await client.bookings.confirm({ id: booking.id });
    await expect(seats(client, departure.id)).resolves.toEqual([2, 0, 0]);

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.passengers.map((row) => [row.passengerType, row.takesSeat])).toEqual([
      ['adult', true],
      ['adult', true],
      ['infant', false],
    ]);
    expect(detail.price.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ passengerType: 'infant', amount: 100_000 }),
      ]),
    );

    const { passengers } = await client.operations.manifest({ departureId: departure.id });

    expect(passengers.map((row) => row.passengerType)).toEqual(['adult', 'adult', 'infant']);
  });

  it('never frees or takes seats already sold when the setting changes', async () => {
    const client = clientAs(newOrg());
    const { departure } = await withInfants(client, 4);

    const before = await client.bookings.create({
      departureId: departure.id,
      passengers: [two[0] ?? {}, baby],
    });

    await client.bookings.confirm({ id: before.id });
    await expect(seats(client, departure.id)).resolves.toEqual([2, 0, 2]);

    await client.settings.update({ infantsTakeSeats: false });
    await expect(seats(client, departure.id)).resolves.toEqual([2, 0, 2]);

    // A new infant takes none; the earlier one keeps theirs.
    const after = await client.bookings.create({
      departureId: departure.id,
      passengers: [two[1] ?? {}, { ...baby, firstName: 'Tuya' }],
    });

    await client.bookings.confirm({ id: after.id });
    await expect(seats(client, departure.id)).resolves.toEqual([3, 0, 1]);

    await client.settings.update({ infantsTakeSeats: true });
    await expect(seats(client, departure.id)).resolves.toEqual([3, 0, 1]);
  });

  it('frees or takes a seat when a passenger becomes or stops being an infant', async () => {
    const client = clientAs(newOrg());
    const { departure } = await withInfants(client, 3);

    await client.settings.update({ infantsTakeSeats: false });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [...two, baby],
    });

    await client.bookings.confirm({ id: booking.id });

    const [first, , infant] = (await client.bookings.get({ id: booking.id })).passengers;

    await client.passengers.update({ id: first?.id ?? '', passengerType: 'infant' });
    await expect(seats(client, departure.id)).resolves.toEqual([1, 0, 2]);

    await client.passengers.update({ id: infant?.id ?? '', passengerType: 'child' });
    await expect(seats(client, departure.id)).resolves.toEqual([2, 0, 1]);

    // The last seat-taker can't stop taking a seat or leave.
    const second = (await client.bookings.get({ id: booking.id })).passengers[1];

    await client.passengers.update({ id: infant?.id ?? '', passengerType: 'infant' });
    await expect(
      client.passengers.update({ id: second?.id ?? '', passengerType: 'infant' }),
    ).rejects.toThrow('A booking keeps at least one traveller who takes a seat');
    await expect(client.passengers.remove({ id: second?.id ?? '' })).rejects.toThrow(
      'A booking keeps at least one traveller who takes a seat',
    );
  });

  it('refuses a booking with no traveller who takes a seat', async () => {
    const client = clientAs(newOrg());
    const { departure } = await withInfants(client, 3);

    await client.settings.update({ infantsTakeSeats: false });
    await expect(
      client.bookings.create({
        departureId: departure.id,
        contactName: 'Saraa',
        contactPhone: '+97699001100',
        passengers: [baby],
      }),
    ).rejects.toThrow('A booking needs at least one traveller who takes a seat');
  });

  it('keeps the database seat check on seat-taking passengers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await withInfants(client, 2);
    const booking = await client.bookings.create({ departureId: departure.id, passengers: two });

    await client.bookings.confirm({ id: booking.id });

    // A third seat-taker written past the API is refused at commit.
    await expect(
      withOrg(org, (tx) =>
        tx.execute(
          sql`insert into tms_passengers (id, org_id, booking_id, departure_id, passenger_type, takes_seat) values (gen_random_uuid()::text, ${org}, ${booking.id}, ${departure.id}, 'adult', true)`,
        ),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'tms_departures_seat_count' } });
    await expect(
      withOrg(org, (tx) =>
        tx.execute(
          sql`insert into tms_passengers (id, org_id, booking_id, departure_id, passenger_type, takes_seat, traveller_only) values (gen_random_uuid()::text, ${org}, ${booking.id}, ${departure.id}, 'infant', false, true)`,
        ),
      ),
    ).resolves.toBeDefined();
  });

  it('quotes and books a tailor-made trip with seats for those who take one', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ infantsTakeSeats: false });

    const enquiry = await enquiryFor(client, { infants: 1 });
    const { draft } = await pricedDraft(client, enquiry.id);

    await expect(client.quotations.get({ id: draft.id })).resolves.toMatchObject({
      travellers: 4,
      seats: 3,
    });
    await client.quotations.issue({ id: draft.id });
    await client.quotations.accept({ id: draft.id });

    const booking = await client.quotations.convert({
      quotationId: draft.id,
      startDate: daysFromNow(40),
      travellers: [{}, {}, {}, {}],
    });

    await expect(client.departures.get({ id: booking.departureId })).resolves.toMatchObject({
      capacity: 3,
    });
  });
});
