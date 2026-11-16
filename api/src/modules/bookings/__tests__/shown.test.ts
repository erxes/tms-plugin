import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('what a booking tells the office', () => {
  it('asks nothing more of a cancelled booking and shows the refund it is owed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 5, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const listed = async () =>
      (await client.bookings.list({ departureId: departure.id, limit: 10 })).items;

    await client.bookings.confirm({ id: booking.id });
    await withOrg(org, (tx) =>
      tx.update(bookings).set({ paidAmount: 400_000 }).where(eq(bookings.id, booking.id)),
    );

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      toPay: 600_000,
      refundDue: 0,
    });

    await client.bookings.cancel({ id: booking.id, reason: 'Ill' });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      toPay: 0,
      refundDue: 200_000,
    });
    expect(await listed()).toMatchObject([{ toPay: 0, refundDue: 200_000 }]);

    await withOrg(org, (tx) =>
      tx
        .update(bookings)
        .set({ cancelledAt: sql`now() - interval '25 days'` })
        .where(eq(bookings.id, booking.id)),
    );

    expect(await listed()).toMatchObject([{ toPay: 0, refundDue: 200_000 }]);

    await withOrg(org, (tx) =>
      tx.update(bookings).set({ refundPercent: null }).where(eq(bookings.id, booking.id)),
    );

    expect(await listed()).toMatchObject([{ toPay: 0, refundDue: 400_000 }]);
  });

  it('owes a reinstated booking no refund', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 5, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.bookings.confirm({ id: booking.id });
    await withOrg(org, (tx) =>
      tx.update(bookings).set({ paidAmount: 400_000 }).where(eq(bookings.id, booking.id)),
    );
    await client.bookings.cancel({ id: booking.id, reason: 'Ill' });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      refundPercent: 50,
      refundDue: 200_000,
    });

    await client.bookings.reinstate({ id: booking.id });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'on_hold',
      refundPercent: null,
      refundDue: 0,
    });
  });

  it('names the channel a booking came through', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);

    const channel = await client.channels.create({
      name: 'Steppe Travel Web',
      kind: 'api',
      commissionPercent: 5,
    });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation: 3 });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
      channel: 'api',
      channelId: channel.id,
    });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      channel: 'api',
      channelName: 'Steppe Travel Web',
    });
    expect(
      (await client.bookings.list({ departureId: departure.id, limit: 10 })).items,
    ).toMatchObject([{ channelName: 'Steppe Travel Web' }]);

    await expect(
      client.bookings.create({
        departureId: departure.id,
        passengers: people(2),
        channel: 'api',
        channelId: channel.id,
      }),
    ).rejects.toMatchObject({
      message: `Only 1 seat is left for this channel on ${departure.code}`,
    });
  });

  it('says a seat, not seats, when one is left', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 3);

    await client.bookings.create({ departureId: departure.id, passengers: people(2) });

    await expect(
      client.bookings.create({ departureId: departure.id, passengers: people(2) }),
    ).rejects.toMatchObject({ message: `Only 1 seat is left on ${departure.code}` });
  });
});
