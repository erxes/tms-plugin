import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('money and currencies', () => {
  it('refuses a currency code that is not ISO 4217 wherever a currency is given', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp' });

    const service = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Ger night',
      unitCost: 100_000,
      currency: 'MNT',
    });

    await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const line = await client.costs.addPlanned({
      departureId: departure.id,
      serviceId: service.id,
      quantity: 1,
    });

    const refused = { code: 'BAD_REQUEST' };

    await expect(
      client.tours.create({ code: 'AAA1', name: 'Steppe', durationDays: 1, currency: 'AAA' }),
    ).rejects.toMatchObject(refused);
    await expect(client.suppliers.create({ name: 'Ulaan', currency: 'AAA' })).rejects.toMatchObject(
      refused,
    );
    await expect(
      client.suppliers.addService({
        supplierId: supplier.id,
        name: 'Jeep',
        unitCost: 1,
        currency: 'AAA',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      client.suppliers.updateService({ id: service.id, currency: 'AAA' }),
    ).rejects.toMatchObject(refused);
    await expect(
      client.resources.create({ type: 'guide', name: 'Bold', costRate: 1, currency: 'AAA' }),
    ).rejects.toMatchObject(refused);
    await expect(client.settings.update({ defaultCurrency: 'AAA' })).rejects.toMatchObject(refused);
    await expect(
      client.costs.addPlanned({
        departureId: departure.id,
        quantity: 1,
        unitCost: 1,
        currency: 'AAA',
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      client.costs.updatePlanned({ id: line.id, currency: 'AAA' }),
    ).rejects.toMatchObject(refused);
  });

  it('refuses a resource day rate with no currency', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.resources.create({ type: 'guide', name: 'Bold', costRate: 5_000 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'A day rate needs a currency' });

    const guide = await client.resources.create({
      type: 'guide',
      name: 'Bold',
      costRate: 5_000,
      currency: 'USD',
    });

    await expect(client.resources.update({ id: guide.id, currency: null })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'A day rate needs a currency',
    });
  });

  it("counts each cost line in its own currency's smallest unit", async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10, 1);

    const yen = await client.costs.addPlanned({
      departureId: departure.id,
      description: 'Train',
      quantity: 4,
      unitCost: 5_000,
      currency: 'JPY',
      exchangeRate: 23,
    });

    const dinar = await client.costs.addPlanned({
      departureId: departure.id,
      description: 'Visa',
      quantity: 2,
      unitCost: 10_500,
      currency: 'BHD',
      exchangeRate: 9_000,
    });

    expect(yen.plannedTotal).toBe(46_000_000);
    expect(dinar.plannedTotal).toBe(18_900_000);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.bookings.confirm({ id: booking.id });

    for (const task of await client.tasks.addChecklist({ departureId: departure.id }))
      await client.tasks.update({ id: task.id, status: 'completed' });

    await client.operations.markReady({ id: departure.id });
    await client.departures.start({ id: departure.id });

    const actual = await client.costs.recordActual({
      id: yen.id,
      actualQuantity: 4,
      actualUnitCost: 5_500,
      exchangeRate: 23,
    });

    expect(actual.actualTotal).toBe(50_600_000);

    const [row] = await client.reports.profitability({ from: daysFromNow(0), to: daysFromNow(2) });

    expect(row).toMatchObject({
      currency: 'MNT',
      plannedCost: 64_900_000,
      actualCost: 50_600_000,
      cost: 69_500_000,
    });
  });
});
