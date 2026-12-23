import { describe, expect, it } from 'vite-plus/test';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('viewing one sales channel', () => {
  it('keeps holds, waitlist entries and invoices on their own channel for a shared departure', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 2);
    const web = await client.channels.create({ name: 'Web', kind: 'website' });
    const office = await client.channels.create({ name: 'Office', kind: 'direct' });
    const scope = { channelId: web.id };
    const empty = { channelId: office.id };

    await client.listings.save({ ...scope, tourId: tour.id });
    await client.listings.save({ ...empty, tourId: tour.id });

    const request = { departureId: departure.id, seats: 1, idempotencyKey: 'shared-seat' };
    const hold = await client.holds.create({ ...scope, ...request });

    await expect(client.holds.create({ ...empty, ...request })).rejects.toMatchObject({
      status: 409,
    });

    const booking = await client.bookings.create({
      ...scope,
      departureId: departure.id,
      passengers: people(1),
    });

    const payment = await client.payments.request({ bookingId: booking.id, amount: 100_000 });

    const customer = addCustomer(org, {
      firstName: 'Synthetic',
      lastName: 'Traveller',
      primaryPhone: '+97699112233',
    });

    const entry = await client.waitlist.add({
      ...scope,
      departureId: departure.id,
      customerId: customer.id,
      seats: 1,
    });

    expect((await client.holds.listAll(scope)).items.map((item) => item.id)).toContain(hold.id);
    await expect(client.waitlist.listAll(scope)).resolves.toMatchObject({
      items: [{ id: entry.id }],
    });
    await expect(client.payments.listAll(scope)).resolves.toMatchObject({
      items: [{ id: payment.id }],
    });
    await expect(client.holds.listAll(empty)).resolves.toMatchObject({ items: [] });
    await expect(client.waitlist.listAll(empty)).resolves.toMatchObject({ items: [] });
    await expect(client.payments.listAll(empty)).resolves.toMatchObject({ items: [] });
    await expect(clientAs(newOrg()).payments.listAll(scope)).resolves.toMatchObject({ items: [] });
    await expect(clientAs(org, []).payments.listAll(scope)).rejects.toMatchObject({ status: 403 });
  });

  it('lists the tours, bookings and sales of that channel only', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const listed = await openDeparture(client);
    const unlisted = await openDeparture(client);
    const channel = await client.channels.create({ name: 'Steppe Travel', kind: 'agent' });
    const hidden = await client.channels.create({ name: 'Old Partner', kind: 'agent' });

    await client.listings.save({ channelId: channel.id, tourId: listed.tour.id });
    await client.listings.save({
      channelId: hidden.id,
      tourId: unlisted.tour.id,
      published: false,
    });

    const sold = await client.bookings.create({
      departureId: listed.departure.id,
      channelId: channel.id,
      passengers: people(2),
    });

    await client.bookings.create({ departureId: unlisted.departure.id, passengers: people(1) });

    const tours = await client.tours.list({ channelId: channel.id });
    const bookings = await client.bookings.list({ channelId: channel.id });

    const sales = await client.reports.channelSales({
      from: daysFromNow(0),
      to: daysFromNow(60),
      channelId: channel.id,
    });

    expect(tours.items.map((tour) => tour.id)).toEqual([listed.tour.id]);
    expect(bookings.items.map((booking) => booking.id)).toEqual([sold.id]);
    expect(sales.map((row) => row.channelId)).toEqual([channel.id]);
    await expect(client.tours.list({ channelId: hidden.id })).resolves.toMatchObject({
      items: [],
    });
    expect((await client.tours.list({})).items.map((tour) => tour.id)).toEqual(
      expect.arrayContaining([listed.tour.id, unlisted.tour.id]),
    );
    await expect(clientAs(newOrg()).bookings.list({ channelId: channel.id })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

describe('channel overview', () => {
  it('counts only the chosen channel and respects both the allocation and shared seats', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10, 8);
    const other = await openDeparture(client, 2, 9);
    const channel = await client.channels.create({ name: 'Website', kind: 'website' });
    const partner = await client.channels.create({ name: 'Partner', kind: 'agent' });
    const scope = { channelId: channel.id };
    const range = { from: daysFromNow(0), to: daysFromNow(30) };

    await client.listings.save({ ...scope, tourId: tour.id, allocation: 4 });
    await client.listings.save({ channelId: partner.id, tourId: tour.id });
    await client.tasks.create({
      departureId: other.departure.id,
      kind: 'incident',
      title: 'Other tour',
    });

    const sold = await client.bookings.create({
      ...scope,
      departureId: departure.id,
      passengers: people(2),
    });

    await client.bookings.confirm({ id: sold.id });
    await client.bookings.create({
      channelId: partner.id,
      departureId: departure.id,
      passengers: people(3),
    });
    await expect(client.reports.overview({ ...range, ...scope })).resolves.toMatchObject({
      activeTours: 1,
      departures: 1,
      passengers: 2,
      heldSeats: 0,
      capacity: 4,
      bookingsByStatus: { confirmed: 1 },
      openIncidents: 0,
      money: null,
    });
    await expect(client.reports.overview(range)).resolves.toMatchObject({
      activeTours: 2,
      departures: 2,
      passengers: 2,
      heldSeats: 3,
      capacity: 12,
      openIncidents: 1,
    });
    await expect(client.reports.attention(scope)).resolves.toMatchObject({
      fewSeats: 1,
      soldOut: 0,
    });
    await expect(client.departures.list(scope)).resolves.toMatchObject({
      items: [
        { id: departure.id, confirmedSeats: 2, heldSeats: 0, availableSeats: 2, capacity: 4 },
      ],
    });
    await expect(
      client.departures.calendar({ ...scope, date: departure.startDate }),
    ).resolves.toMatchObject({
      days: [{ startDate: departure.startDate, count: 1 }],
    });
    await expect(client.operations.dashboard(scope)).resolves.toMatchObject({
      summary: { total: 1 },
      items: [{ id: departure.id }],
    });
    await client.bookings.create({ departureId: departure.id, passengers: people(5) });
    await expect(client.reports.overview({ ...range, ...scope })).resolves.toMatchObject({
      soldOut: 1,
      capacity: 2,
      passengers: 2,
      heldSeats: 0,
    });
    await expect(client.reports.attention(scope)).resolves.toMatchObject({
      fewSeats: 0,
      soldOut: 1,
    });
    await expect(
      clientAs(newOrg()).reports.overview({ ...range, ...scope }),
    ).resolves.toMatchObject({
      activeTours: 0,
      departures: 0,
      passengers: 0,
      bookingsByStatus: {},
    });
    await expect(clientAs(org, []).reports.overview({ ...range, ...scope })).rejects.toMatchObject({
      status: 403,
    });
  });

  it('keeps tour defaults, overrides and live holds separate across a channel page', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 8, 8);
    const { id: channelId } = await client.channels.create({ name: 'Agent', kind: 'agent' });
    const scope = { channelId, tourId: tour.id };
    const override = { ...scope, departureId: departure.id };

    const sibling = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(9),
      capacity: 10,
    });

    await client.listings.save({ ...scope, allocation: 2 });
    await client.listings.save({ ...override, allocation: null });
    await expect(client.departures.list({ channelId, search: tour.name })).resolves.toMatchObject({
      items: [
        { id: departure.id, availableSeats: 8 },
        { id: sibling.id, availableSeats: 2 },
      ],
    });

    const hold = await client.holds.create({ channelId, departureId: departure.id, seats: 1 });

    await client.listings.save({ ...override, published: false });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({
      items: [
        { id: departure.id, heldSeats: 1, availableSeats: 0 },
        { id: sibling.id, availableSeats: 2 },
      ],
    });
    await client.holds.release({ id: hold.id });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({
      items: [{ id: sibling.id }],
    });

    await client.listings.save({ ...scope, published: false });
    await client.listings.save({ ...override, allocation: 4 });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({
      items: [{ id: departure.id, availableSeats: 4 }],
    });
    await expect(
      client.departures.calendar({ channelId, date: departure.startDate, search: tour.name }),
    ).resolves.toMatchObject({
      days: [{ startDate: departure.startDate, count: 1 }],
      nextStartDate: null,
    });
  });

  it('uses departure overrides and keeps sales when a listing is taken down', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 8, 8);
    const { id: channelId } = await client.channels.create({ name: 'Agent', kind: 'agent' });
    const target = { channelId, tourId: tour.id, departureId: departure.id };

    await client.listings.save({ channelId, tourId: tour.id });
    await client.listings.save({ ...target, published: false });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({ items: [] });
    await client.listings.save({ ...target, published: true, allocation: 3 });
    await client.bookings.create({ channelId, departureId: departure.id, passengers: people(1) });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({
      items: [{ heldSeats: 1, availableSeats: 2 }],
    });
    await client.listings.save({ ...target, published: false });
    await expect(client.departures.list({ channelId })).resolves.toMatchObject({
      items: [{ heldSeats: 1, availableSeats: 0 }],
    });
  });
});
