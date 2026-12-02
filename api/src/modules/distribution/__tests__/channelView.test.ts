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
