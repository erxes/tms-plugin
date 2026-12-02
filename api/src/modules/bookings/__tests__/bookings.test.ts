import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { ALL, clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

const soldOut = { code: 'CONFLICT', data: { code: 'SOLD_OUT' } };

describe('bookings', () => {
  it('holds seats, prices the group and confirms', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);
    const bat = addCustomer(org, { firstName: 'Bat' });

    const booking = await client.bookings.create({
      departureId: departure.id,
      customerId: bat.id,
      passengers: [
        { firstName: 'Bat', roomType: 'single' },
        { firstName: 'Saraa' },
        { firstName: 'Tuya', passengerType: 'child' },
      ],
    });

    expect(booking).toMatchObject({
      status: 'on_hold',
      number: 'TB-000001',
      currency: 'MNT',
      totalAmount: 2_750_000,
    });
    expect(booking.price.lines.map((line) => [line.label, line.quantity, line.amount])).toEqual([
      ['Adult', 2, 2_000_000],
      ['Single supplement', 1, 150_000],
      ['Child', 1, 600_000],
    ]);
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      heldSeats: 3,
      confirmedSeats: 0,
      availableSeats: 7,
    });

    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      heldSeats: 0,
      confirmedSeats: 3,
      availableSeats: 7,
    });

    const types = (await eventsOf(org)).map((event) => event.type);

    expect(types).toContain('tms.booking.created');
    expect(types).toContain('tms.booking.confirmed');
    expect(
      (await eventsOf(org)).find((event) => event.type === 'tms.booking.confirmed')?.subject_id,
    ).toBe(bat.id);
  });

  it('uses the group price once the group is big enough', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);
    const quote = await client.prices.quote({ departureId: departure.id, passengers: people(5) });

    expect(quote).toMatchObject({ subtotal: 4_500_000, total: 4_500_000 });
  });

  it('never sells more seats than the departure has, even at the same moment', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 3);

    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        client.bookings.create({ departureId: departure.id, passengers: people(1) }),
      ),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: soldOut,
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      availableSeats: 0,
      soldOut: true,
    });
  });

  it('gives seats back when a hold expires or a booking is cancelled', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 2);

    const first = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await expect(
      client.holds.create({ departureId: departure.id, seats: 1 }),
    ).rejects.toMatchObject(soldOut);

    await withOrg(org, (tx) =>
      tx.update(holds).set({ expiresAt: sql`now() - interval '1 minute'` }),
    );

    const second = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    // The first hold lapsed: confirming it is a new sale, and the seats are gone.
    await expect(client.bookings.confirm({ id: first.id })).rejects.toMatchObject(soldOut);
    await client.bookings.cancel({ id: second.id, reason: 'Changed plans' });
    await expect(client.bookings.confirm({ id: first.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('returns the first booking for a repeated idempotency key', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);

    const request = {
      departureId: departure.id,
      passengers: people(2),
      idempotencyKey: 'cart-123456',
    };

    const first = await client.bookings.create(request);
    const again = await client.bookings.create(request);

    expect(again.id).toBe(first.id);
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      heldSeats: 2,
    });
  });

  it('takes over a hold made by another plugin', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 4);
    const hold = await client.holds.create({ departureId: departure.id, seats: 2 });

    const booking = await client.bookings.create({
      departureId: departure.id,
      holdId: hold.id,
      passengers: people(3),
    });

    expect(booking).toMatchObject({ status: 'on_hold', holdId: hold.id });
    await expect(client.holds.get({ id: hold.id })).resolves.toMatchObject({
      seats: 3,
      live: true,
    });
    await client.bookings.confirm({ id: booking.id });
    await expect(client.holds.get({ id: hold.id })).resolves.toMatchObject({ status: 'confirmed' });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 3,
      heldSeats: 0,
    });
  });

  it('keeps a confirmed price and checks seats when passengers change', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 3);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await client.passengers.add({
      bookingId: booking.id,
      firstName: 'Third',
      passengerType: 'child',
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: 2_600_000,
    });
    await client.bookings.confirm({ id: booking.id });
    await expect(
      client.passengers.add({ bookingId: booking.id, firstName: 'Fourth' }),
    ).rejects.toMatchObject(soldOut);

    const { passengers } = await client.bookings.get({ id: booking.id });

    await client.passengers.remove({ id: passengers[0]?.id ?? '' });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: 2_600_000,
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 2,
    });
  });

  it('keeps what an edit of a passenger does not send, and so the price', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 3);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [
        { firstName: 'Anu', lastName: 'Bat', passengerType: 'child', nationality: 'MN' },
      ],
    });

    const { passengers } = await client.bookings.get({ id: booking.id });

    await expect(
      client.passengers.update({ id: passengers[0]?.id ?? '', documentNumber: 'E7654321' }),
    ).resolves.toMatchObject({
      documentNumber: 'E7654321',
      lastName: 'Bat',
      passengerType: 'child',
      nationality: 'MN',
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: 600_000,
    });
  });

  it('works out the refund from the cancellation policy', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.bookings.confirm({ id: booking.id });

    // 10 days out: the 7-day tier, 50%; nothing was paid yet.
    await expect(client.bookings.cancel({ id: booking.id, reason: 'Ill' })).resolves.toMatchObject({
      status: 'cancelled',
      refundPercent: 50,
      refundDue: 0,
    });
    await expect(client.bookings.cancel({ id: booking.id, reason: 'Again' })).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
  });

  it('hides passport data from members without the permission', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 5);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', documentNumber: 'E1234567', birthDate: '1990-01-01' }],
    });

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.passengerPersonal),
      'clerk',
    );

    await expect(clerk.bookings.get({ id: booking.id })).resolves.toMatchObject({
      passengers: [{ firstName: 'Bat', documentNumber: '', birthDate: null, personalHidden: true }],
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      passengers: [{ documentNumber: 'E1234567', personalHidden: false }],
    });
    await expect(
      clerk.bookings.create({
        departureId: departure.id,
        passengers: [{ firstName: 'X', documentNumber: 'Y' }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it("shows and changes only its own organisation's bookings", async () => {
    const theirs = clientAs(newOrg());
    const { departure } = await openDeparture(theirs, 5);

    const booking = await theirs.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const ours = clientAs(newOrg());

    await expect(ours.bookings.list({})).resolves.toMatchObject({ items: [] });
    await expect(ours.bookings.confirm({ id: booking.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      ours.bookings.create({ departureId: departure.id, passengers: people(1) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses members without the permission', async () => {
    const org = newOrg();
    const { departure } = await openDeparture(clientAs(org), 5);
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.bookingView], 'viewer');

    await expect(
      viewer.bookings.create({ departureId: departure.id, passengers: people(1) }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.bookings.list({})).resolves.toMatchObject({ items: [] });
  });
});

describe('reinstating', () => {
  it('brings a cancelled booking back on hold at the current price, if seats are left', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 4);
    const bold = addCustomer(org, { firstName: 'Bold' });

    const booking = await client.bookings.create({
      departureId: departure.id,
      customerId: bold.id,
      passengers: people(2),
    });

    await client.bookings.confirm({ id: booking.id });
    await expect(client.bookings.reinstate({ id: booking.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

    const taker = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    await expect(client.bookings.reinstate({ id: booking.id })).rejects.toMatchObject(soldOut);

    await client.bookings.cancel({ id: taker.id, reason: 'Made room' });

    await expect(client.bookings.reinstate({ id: booking.id })).resolves.toMatchObject({
      status: 'on_hold',
      cancelledAt: null,
      cancelReason: null,
      totalAmount: 2_000_000,
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      heldSeats: 2,
      availableSeats: 2,
    });
    expect(
      (await eventsOf(org)).find((event) => event.type === 'tms.booking.reinstated'),
    ).toMatchObject({ subject_id: bold.id });
    await expect(
      clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.bookingCancel),
      ).bookings.reinstate({ id: booking.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
