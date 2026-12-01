import { describe, expect, it } from 'vite-plus/test';
import { shop, text, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

describe('room types on the website', () => {
  it('books the room each passenger asks for and charges the supplement for a single', async () => {
    const { client, departure, key } = await shop();

    const booked = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      contactName: 'Bat',
      contactEmail: 'bat@example.mn',
      passengers: [
        { firstName: 'Bat', roomType: 'single' },
        { firstName: 'Od', roomType: 'shared' },
      ],
    });

    expect(booked.status).toBe(200);
    expect(booked.body.totalAmount).toBe(2_150_000);
    await expect(client.bookings.get({ id: text(booked.body.id) })).resolves.toMatchObject({
      passengers: [{ roomType: 'single' }, { roomType: 'shared' }],
    });

    const refused = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', roomType: 'suite' }],
    });

    expect(refused.status).toBe(400);
  });
});
