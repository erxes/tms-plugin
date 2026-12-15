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

  it('keeps the cutoff the same time before the departure when its time changes', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);

    await client.settings.update({ timezone: 'Asia/Ulaanbaatar', salesCloseHours: 24 });

    const start = daysFromNow(40);

    const departure = await client.departures.create({
      tourId: tour.id,
      startDate: start,
      departureTime: '09:00',
      capacity: 5,
    });

    const later = await client.departures.update({ id: departure.id, departureTime: '15:00' });

    expect(later.bookingCutoff).toEqual(new Date(`${addDays(start, -1)}T07:00:00Z`));

    const own = new Date(`${addDays(start, -5)}T02:00:00Z`);

    await client.departures.update({ id: departure.id, bookingCutoff: own.toISOString() });

    const earlier = await client.departures.update({ id: departure.id, departureTime: '08:00' });

    expect(earlier.bookingCutoff).toEqual(new Date(`${addDays(start, -6)}T19:00:00Z`));
  });

  it('lets no hold outlast the sales cutoff', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);
    const cutoff = new Date(Date.now() + 10 * 60_000);

    const departure = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(20),
      capacity: 5,
      bookingCutoff: cutoff.toISOString(),
    });

    await client.departures.open({ id: departure.id });

    const hold = await client.holds.create({ departureId: departure.id, seats: 2, minutes: 120 });

    expect(hold.expiresAt).toEqual(cutoff);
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

    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 30, balanceDaysBefore: 14, installments: 0 },
      confirmNeedsDeposit: true,
    });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    expect(booking).toMatchObject({ totalAmount: 1_000_000 });

    await expect(client.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Take the deposit before confirming',
    );

    await withOrg(org, (tx) =>
      tx.update(bookings).set({ paidAmount: 300_000 }).where(eq(bookings.id, booking.id)),
    );

    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });

    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 0, balanceDaysBefore: 14, installments: 0 },
    });

    const noDeposit = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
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
    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 30, balanceDaysBefore: 14, installments: 0 },
      confirmNeedsDeposit: true,
    });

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
});
