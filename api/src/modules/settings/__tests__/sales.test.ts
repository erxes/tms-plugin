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
});
