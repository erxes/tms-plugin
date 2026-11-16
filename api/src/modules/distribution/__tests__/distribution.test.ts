import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  auditOf,
  type Client,
  clientAs,
  daysFromNow,
  eventsOf,
  newOrg,
  openDeparture,
  people,
} from '#/test/helpers.ts';

const refused = (code: string) => ({ code: 'CONFLICT', data: { code } });

const agency = async (client: Client, commissionPercent = 10) =>
  client.channels.create({ name: 'Nomad Agency', kind: 'agent', commissionPercent });

describe('sales channels', () => {
  it('sells through a channel only what is listed for it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10);
    const channel = await agency(client);

    const book = () =>
      client.bookings.create({
        departureId: departure.id,
        channelId: channel.id,
        passengers: people(2),
      });

    await expect(book()).rejects.toMatchObject(refused('NOT_LISTED'));

    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    await expect(book()).resolves.toMatchObject({
      channelId: channel.id,
      channel: 'agent',
      status: 'on_hold',
      price: { commissionPercent: 10, commission: 200_000, total: 2_000_000 },
    });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, published: false });

    await expect(book()).rejects.toMatchObject(refused('NOT_LISTED'));
    expect(
      (await eventsOf(org)).filter((event) => event.type.startsWith('tms.listing.')),
    ).toMatchObject([
      { type: 'tms.listing.published', payload: { channelId: channel.id, tourId: tour.id } },
      { type: 'tms.listing.unpublished', payload: { channelId: channel.id, tourId: tour.id } },
    ]);
  });

  it('keeps a channel within its allocation while the office sells the rest', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);
    const channel = await agency(client);

    await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation: 3 });

    const book = (seats: number, channelId: string | null = channel.id) =>
      client.bookings.create({ departureId: departure.id, channelId, passengers: people(seats) });

    await expect(book(4)).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { code: 'SOLD_OUT', available: 3, requested: 4 },
    });

    const booking = await book(2);

    await client.bookings.confirm({ id: booking.id });

    await expect(book(2)).rejects.toMatchObject(refused('SOLD_OUT'));
    await expect(book(1)).resolves.toMatchObject({ status: 'on_hold' });
    await expect(
      client.passengers.add({ bookingId: booking.id, firstName: 'One more' }),
    ).rejects.toMatchObject(refused('SOLD_OUT'));
    await expect(book(7, null)).resolves.toMatchObject({ channelId: null, channel: 'direct' });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 2,
      heldSeats: 8,
      availableSeats: 0,
    });
  });

  it("lets a departure's own listing replace the tour's", async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);
    const channel = await agency(client);

    const second = await client.departures.create({
      tourId: tour.id,
      startDate: departure.startDate,
      capacity: 10,
    });

    await client.departures.open({ id: second.id });
    await client.listings.save({ channelId: channel.id, tourId: tour.id });
    await client.listings.save({
      channelId: channel.id,
      tourId: tour.id,
      departureId: second.id,
      published: false,
      commissionPercent: 15,
    });

    const book = (departureId: string) =>
      client.bookings.create({ departureId, channelId: channel.id, passengers: people(1) });

    await expect(book(second.id)).rejects.toMatchObject(refused('NOT_LISTED'));

    await client.listings.save({
      channelId: channel.id,
      tourId: tour.id,
      departureId: second.id,
      commissionPercent: 15,
    });

    await expect(book(second.id)).resolves.toMatchObject({ price: { commissionPercent: 15 } });
    await expect(book(departure.id)).resolves.toMatchObject({ price: { commissionPercent: 10 } });
    await expect(client.listings.list({ channelId: channel.id })).resolves.toHaveLength(2);
  });

  it('stops selling at the channel cutoff and when the channel is switched off', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10, 30);
    const channel = await agency(client);

    const book = () =>
      client.bookings.create({
        departureId: departure.id,
        channelId: channel.id,
        passengers: people(1),
      });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, cutoffDays: 45 });

    await expect(book()).rejects.toMatchObject(refused('CHANNEL_CUTOFF'));

    const tomorrow = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(1),
      capacity: 10,
    });

    await client.departures.open({ id: tomorrow.id });
    await client.listings.save({ channelId: channel.id, tourId: tour.id, cutoffDays: 1 });
    await expect(
      client.bookings.create({
        departureId: tomorrow.id,
        channelId: channel.id,
        passengers: people(1),
      }),
    ).rejects.toMatchObject({
      message: 'Nomad Agency stops selling 1 day before a departure starts',
    });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, cutoffDays: 7 });

    await expect(book()).resolves.toMatchObject({ status: 'on_hold' });

    await client.channels.update({ id: channel.id, active: false });

    await expect(book()).rejects.toMatchObject(refused('CHANNEL_INACTIVE'));
    expect((await auditOf(org)).map((entry) => entry.action)).toContain('tms.channel.deactivated');
  });

  it("prices a channel's bookings with its own price where it has one", async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);
    const channel = await agency(client, 0);

    await client.listings.save({ channelId: channel.id, tourId: tour.id });
    await client.prices.create({
      tourId: tour.id,
      channelId: channel.id,
      passengerType: 'adult',
      amount: 850_000,
    });

    const quote = (channelId: string | null) =>
      client.prices.quote({ departureId: departure.id, channelId, passengers: people(2) });

    await expect(quote(channel.id)).resolves.toMatchObject({ total: 1_700_000 });
    await expect(quote(null)).resolves.toMatchObject({ total: 2_000_000 });
    await expect(
      client.bookings.create({
        departureId: departure.id,
        channelId: channel.id,
        passengers: [...people(1), ...people(1, 'child')],
      }),
    ).resolves.toMatchObject({ totalAmount: 1_450_000 });
  });

  it('shows an API key once and stops it when revoked', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);

    const made = await client.apiKeys.create({
      channelId: channel.id,
      name: 'Website',
      scopes: ['catalog:read', 'bookings:write'],
    });

    expect(made.key.startsWith('tmsk.')).toBe(true);
    expect(made.key).toContain(made.prefix);

    const [listed] = await client.apiKeys.list({ channelId: channel.id });

    expect(listed).toMatchObject({ id: made.id, name: 'Website', revokedAt: null });
    expect(JSON.stringify(listed)).not.toContain(made.key.split('.')[2] ?? made.key);

    expect((await client.apiKeys.revoke({ id: made.id })).revokedAt).toBeInstanceOf(Date);
    await expect(
      client.apiKeys.create({
        channelId: channel.id,
        name: 'Late',
        scopes: ['catalog:read'],
        expiresAt: new Date(Date.now() - 1000),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await auditOf(org)).map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['tms.api_key.created', 'tms.api_key.revoked']),
    );
  });

  it('keeps channels to their organisation and to members with the channel permissions', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client, 10);
    const channel = await agency(client);
    const outsider = clientAs(newOrg());

    const viewer = clientAs(
      org,
      ALL.filter(
        (action) => action !== PERMISSIONS.channelManage && action !== PERMISSIONS.channelPublish,
      ),
    );

    await expect(outsider.channels.list({})).resolves.toMatchObject({ items: [] });
    await expect(outsider.channels.get({ id: channel.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await viewer.channels.list({})).items).toHaveLength(1);
    await expect(viewer.channels.create({ name: 'Mine' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.apiKeys.list({ channelId: channel.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      viewer.listings.save({ channelId: channel.id, tourId: tour.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(agency(client)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('keeps the commission and kind of a channel that is switched off', async () => {
    const client = clientAs(newOrg());
    const channel = await agency(client, 12.5);

    await expect(client.channels.update({ id: channel.id, active: false })).resolves.toMatchObject({
      active: false,
      kind: 'agent',
      commissionPercent: 12.5,
    });
  });
});

describe('what the catalog and channels tell other systems', () => {
  it('publishes tour and departure changes', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10, 30);

    await client.tours.update({ id: tour.id, name: 'Gobi in four days' });
    await client.departures.update({ id: departure.id, startDate: daysFromNow(40) });

    const events = await eventsOf(org);

    expect(events.find((event) => event.type === 'tms.tour.created')?.payload).toMatchObject({
      tourId: tour.id,
      code: tour.code,
    });
    expect(events.find((event) => event.type === 'tms.tour.updated')?.payload).toMatchObject({
      tourId: tour.id,
      name: 'Gobi in four days',
      changed: ['name'],
    });
    expect(events.find((event) => event.type === 'tms.departure.updated')?.payload).toMatchObject({
      departureId: departure.id,
      rescheduled: true,
      from: { startDate: departure.startDate },
      to: { startDate: daysFromNow(40), endDate: daysFromNow(42) },
    });
  });

  it('reports sales by channel, the office apart', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10, 30);
    const channel = await agency(client);

    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    const book = async (channelId: string | null, seats: number) => {
      const booking = await client.bookings.create({
        departureId: departure.id,
        channelId,
        passengers: people(seats),
      });

      await client.bookings.confirm({ id: booking.id });

      return booking;
    };

    await book(channel.id, 2);
    await book(null, 1);
    await client.bookings.cancel({ id: (await book(channel.id, 1)).id, reason: 'Sick' });

    const report = await client.reports.channelSales({
      from: daysFromNow(0),
      to: daysFromNow(60),
    });

    expect(report).toEqual([
      {
        channelId: channel.id,
        channelName: 'Nomad Agency',
        channel: 'agent',
        currency: 'MNT',
        bookings: 1,
        cancelled: 1,
        revenue: 2_000_000,
        commission: 200_000,
      },
      {
        channelId: null,
        channelName: null,
        channel: 'direct',
        currency: 'MNT',
        bookings: 1,
        cancelled: 0,
        revenue: 1_000_000,
        commission: 0,
      },
    ]);
    await expect(
      clientAs(newOrg()).reports.channelSales({ from: daysFromNow(0), to: daysFromNow(60) }),
    ).resolves.toEqual([]);
  });
});
