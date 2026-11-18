import { describe, expect, it } from 'vite-plus/test';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('booking numbers', () => {
  it('carries on from a raised next number and never goes back down', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);

    await client.settings.update({ bookingPrefix: 'ZT', nextBookingNumber: 4200 });

    const first = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    expect(first.number).toBe('ZT-004200');

    await expect(client.settings.update({ nextBookingNumber: 4200 })).rejects.toThrow(
      'can only go up',
    );

    const saved = await client.settings.update({ holdMinutes: 90 });

    expect(saved).toMatchObject({ nextBookingNumber: 4201, holdMinutes: 90 });

    const second = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    expect(second.number).toBe('ZT-004201');
  });

  it('saves an edit that sends nothing as no change', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ bookingPrefix: 'ZT' });

    await expect(client.settings.update({})).resolves.toMatchObject({ bookingPrefix: 'ZT' });
  });
});
