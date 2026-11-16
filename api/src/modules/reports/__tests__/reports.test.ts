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

  it('gives the overview the same cost as the reports, the one its margin takes off', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await client.bookings.confirm({ id: booking.id });
    await client.costs.addPlanned({
      departureId: departure.id,
      description: 'Ger camp',
      quantity: 2,
      unitCost: 300_000,
      currency: 'MNT',
    });

    const range = { from: daysFromNow(0), to: daysFromNow(60) };

    expect(await client.reports.profitability(range)).toMatchObject([
      { revenue: 2_000_000, actualCost: null, cost: 600_000, margin: 1_400_000 },
    ]);
    expect(await client.reports.overview(range)).toMatchObject({
      money: [{ currency: 'MNT', revenue: 2_000_000, cost: 600_000, margin: 1_400_000 }],
    });
  });

  it('counts open incidents and overdue tasks of the period in the overview', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    await client.tasks.create({
      departureId: departure.id,
      title: 'Bus broke down',
      kind: 'incident',
    });
    await client.tasks.create({
      departureId: departure.id,
      title: 'Book the camp',
      dueAt: new Date(Date.now() - 3_600_000),
    });

    const done = await client.tasks.create({
      departureId: departure.id,
      title: 'Print tickets',
      dueAt: new Date(Date.now() - 3_600_000),
    });

    await client.tasks.update({ id: done.id, status: 'completed' });
    await expect(
      client.reports.overview({ from: daysFromNow(0), to: daysFromNow(60) }),
    ).resolves.toMatchObject({ openIncidents: 1, overdueTasks: 1 });
    await expect(
      client.reports.overview({ from: daysFromNow(90), to: daysFromNow(120) }),
    ).resolves.toMatchObject({ openIncidents: 0, overdueTasks: 0 });
  });
});
