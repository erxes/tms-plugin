import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { addDays } from '#/lib/days.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('sales defaults', () => {
  it('closes sales on new departures the set hours before they leave, and keeps that on a move', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);

    await client.settings.update({ timezone: 'Asia/Ulaanbaatar', salesCloseHours: 48 });

    const start = daysFromNow(40);

    const departure = await client.departures.create({
      tourId: tour.id,
      startDate: start,
      departureTime: '09:00',
      capacity: 5,
    });

    const twoDaysBefore = new Date(`${addDays(start, -2)}T01:00:00Z`);

    expect(departure.bookingCutoff).toEqual(twoDaysBefore);

    const open = await client.departures.create({
      tourId: tour.id,
      startDate: start,
      capacity: 5,
      bookingCutoff: null,
    });

    expect(open.bookingCutoff).toBeNull();

    const moved = await client.departures.update({
      id: departure.id,
      startDate: addDays(start, 3),
      bookingCutoff: twoDaysBefore,
    });

    expect(moved.bookingCutoff).toEqual(new Date(`${addDays(start, 1)}T01:00:00Z`));
  });

  it('stops bookings once a new departure is inside the closing hours', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ salesCloseHours: 72 });

    const { departure } = await openDeparture(client, 5, 2);

    await expect(
      client.bookings.create({ departureId: departure.id, passengers: people(1) }),
    ).rejects.toThrow('closed at its cutoff');
  });

  it('asks the set deposit and confirms only once it is paid', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await client.settings.update({ depositPercent: 30, confirmNeedsDeposit: true });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    expect(booking).toMatchObject({ totalAmount: 1_000_000, depositAmount: 300_000 });

    await expect(client.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Take the deposit before confirming',
    );

    await withOrg(org, (tx) =>
      tx.update(bookings).set({ paidAmount: 300_000 }).where(eq(bookings.id, booking.id)),
    );

    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });

    const noDeposit = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
      depositAmount: 0,
    });

    await expect(client.bookings.confirm({ id: noDeposit.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('counts a refunded deposit as unpaid and holds staff to it on channel bookings too', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const channel = await client.channels.create({ name: 'Partner desk', kind: 'agent' });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation: 5 });
    await client.settings.update({ depositPercent: 30, confirmNeedsDeposit: true });

    const refunded = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await withOrg(org, (tx) =>
      tx
        .update(bookings)
        .set({ paidAmount: 300_000, refundedAmount: 300_000 })
        .where(eq(bookings.id, refunded.id)),
    );

    await expect(client.bookings.confirm({ id: refunded.id })).rejects.toThrow(
      'Take the deposit before confirming',
    );

    const viaPartner = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
      channelId: channel.id,
    });

    await expect(client.bookings.confirm({ id: viaPartner.id })).rejects.toThrow(
      'Take the deposit before confirming',
    );
  });

  it('keeps the set deposit share when the price changes', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    await client.settings.update({ depositPercent: 30 });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    expect(booking.depositAmount).toBe(600_000);

    const { passengers } = await client.bookings.get({ id: booking.id });

    await client.passengers.remove({ id: passengers[0]?.id ?? '' });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: 1_000_000,
      depositAmount: 300_000,
    });

    const fixed = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
      depositAmount: 500_000,
    });

    await client.bookings.update({ id: fixed.id, discount: 1_700_000 });

    await expect(client.bookings.get({ id: fixed.id })).resolves.toMatchObject({
      totalAmount: 300_000,
      depositAmount: 300_000,
    });
  });
});
