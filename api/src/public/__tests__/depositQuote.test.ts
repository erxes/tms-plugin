import { describe, expect, it } from 'vite-plus/test';
import { shop, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

// The website shows the quote's schedule before the customer books; the booking must ask the
// same amounts. A per-passenger deposit counts the infant who takes no seat, like the office.

const passengers = [
  { firstName: 'Bat', documentNumber: 'PASS-1', birthDate: '1990-01-01' },
  { firstName: 'Saraa', documentNumber: 'PASS-2', birthDate: '1991-01-01' },
  { firstName: 'Anu', passengerType: 'infant', birthDate: '2026-01-01' },
];

const amounts = (schedule: unknown) =>
  Array.isArray(schedule)
    ? schedule.map((due: unknown) =>
        typeof due === 'object' && due !== null && 'kind' in due && 'amount' in due
          ? { kind: due.kind, amount: due.amount }
          : due,
      )
    : schedule;

describe('the deposit a website shows before booking', () => {
  it('is what the booking then asks, an infant without a seat counted', async () => {
    const { client, tour, departure, key } = await shop(10);

    await client.prices.create({ tourId: tour.id, passengerType: 'infant', amount: 100_000 });
    await client.settings.update({
      infantsTakeSeats: false,
      paymentTerms: {
        depositKind: 'per_passenger',
        deposit: 100_000,
        balanceDaysBefore: 14,
        installments: 0,
      },
    });

    const quote = await call(key, 'POST', '/quotes', {
      departureId: departure.id,
      passengers: passengers.map(({ passengerType }) => ({ passengerType })),
    });

    expect(quote.status).toBe(200);
    expect(quote.body.total).toBe(2_100_000);
    expect(amounts(quote.body.schedule)).toEqual([
      { kind: 'deposit', amount: 300_000 },
      { kind: 'balance', amount: 1_800_000 },
    ]);

    const booked = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      contactName: 'Bat',
      contactEmail: 'bat@example.mn',
      passengers,
    });

    expect(booked.status).toBe(200);
    expect(booked.body.totalAmount).toBe(2_100_000);
    expect(amounts(booked.body.schedule)).toEqual(amounts(quote.body.schedule));
    expect((await client.departures.get({ id: departure.id })).heldSeats).toBe(2);
  });
});
