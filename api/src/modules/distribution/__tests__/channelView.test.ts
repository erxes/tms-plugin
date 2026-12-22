import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('viewing one sales channel', () => {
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
