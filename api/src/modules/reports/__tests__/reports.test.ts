import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('reports', () => {
  it('gives the overview and the reports the same revenue, before commission', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
      channel: 'agent',
      commissionPercent: 10,
    });

    await client.bookings.confirm({ id: booking.id });

    const range = { from: daysFromNow(0), to: daysFromNow(60) };

    expect(await client.reports.profitability(range)).toMatchObject([
      { revenue: 2_000_000, commission: 200_000 },
    ]);
    expect(await client.reports.overview(range)).toMatchObject({
      money: [{ currency: 'MNT', revenue: 2_000_000 }],
    });
  });
});
