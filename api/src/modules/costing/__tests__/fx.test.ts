import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { costs } from '#/db/schema/operations.ts';
import { ALL, clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

const badRate = { code: 'BAD_REQUEST' };
const usdToMnt = { rateFromCurrency: 'USD', rateToCurrency: 'MNT' };
const period = () => ({ from: daysFromNow(0), to: daysFromNow(42) });

describe('departure cost exchange rates', () => {
  it('requires an explicit rate for an inherited foreign supplier price', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);
    const supplier = await client.suppliers.create({ name: 'Foreign camp' });

    const service = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Room',
      currency: 'USD',
      unitCost: 125,
    });

    await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const request = { departureId: departure.id, serviceId: service.id, quantity: 1 };

    await expect(client.costs.addPlanned(request)).rejects.toMatchObject(badRate);
    await expect(client.costs.addPlanned({ ...request, currency: 'MNT' })).rejects.toMatchObject(
      badRate,
    );

    const planned = await client.costs.addPlanned({ ...request, exchangeRate: 2, ...usdToMnt });

    expect(planned).toMatchObject({ currency: 'USD', plannedTotal: 250, fxReviewRequired: false });
    await expect(
      client.costs.updatePlanned({ id: planned.id, currency: 'JPY' }),
    ).rejects.toMatchObject(badRate);
    await expect(
      client.costs.updatePlanned({ id: planned.id, currency: 'JPY', plannedUnitCost: 100 }),
    ).rejects.toMatchObject(badRate);

    const edited = await client.costs.updatePlanned({ id: planned.id, plannedQuantity: 2 });

    expect(edited).toMatchObject({ exchangeRate: 2, plannedTotal: 500 });
  });

  it('validates positivity, precision, parity and explicit currency pairs', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);
    const request = { departureId: departure.id, unitCost: 100, quantity: 1, currency: 'USD' };

    for (const exchangeRate of [undefined, 0, -1, NaN, Infinity, 1e-9, 1_000_001]) {
      await expect(client.costs.addPlanned({ ...request, exchangeRate })).rejects.toMatchObject(
        badRate,
      );
    }

    await expect(
      client.costs.addPlanned({
        ...request,
        exchangeRate: 2,
        rateFromCurrency: 'MNT',
        rateToCurrency: 'USD',
      }),
    ).rejects.toMatchObject(badRate);
    await expect(
      client.costs.addPlanned({ ...request, exchangeRate: 2, rateFromCurrency: 'USD' }),
    ).rejects.toMatchObject(badRate);
    await expect(
      client.costs.addPlanned({ ...request, currency: 'MNT', exchangeRate: 0.99 }),
    ).rejects.toMatchObject(badRate);

    const foreign = await client.costs.addPlanned({ ...request, exchangeRate: 1, ...usdToMnt });
    const domestic = await client.costs.addPlanned({ ...request, currency: 'MNT' });

    expect(foreign).toMatchObject({ plannedTotal: 100, exchangeRate: 1, fxReviewRequired: false });
    expect(domestic).toMatchObject({ plannedTotal: 100, exchangeRate: 1, fxReviewRequired: false });
  });

  it('rounds each line once and leaves plan and bookings intact when actual FX changes', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    const request = {
      departureId: departure.id,
      unitCost: 100,
      quantity: 1,
      currency: 'USD',
      exchangeRate: 0.285,
      ...usdToMnt,
    };

    const first = await client.costs.addPlanned(request);
    const second = await client.costs.addPlanned(request);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const confirmed = await client.bookings.confirm({ id: booking.id });
    await client.operations.markReady({ id: departure.id });
    await client.departures.start({ id: departure.id });
    const before = await client.bookings.get({ id: booking.id });

    const entry = { id: first.id, actualQuantity: 1, actualUnitCost: 100, ...usdToMnt };

    await expect(client.costs.recordActual(entry)).rejects.toMatchObject(badRate);
    await client.costs.recordActual({ ...entry, exchangeRate: 0.435 });

    const [partial] = await client.reports.profitability(period());

    expect(partial).toMatchObject({
      plannedCost: 58,
      actualCost: 44,
      actualMargin: null,
      costVariance: null,
    });
    await expect(
      client.costs.updatePlanned({ id: first.id, exchangeRate: 0.3 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await client.costs.recordActual({ ...entry, exchangeRate: 0.555 });
    await client.costs.recordActual({ ...entry, id: second.id, exchangeRate: 0.425 });

    const lines = await client.costs.list({ departureId: departure.id });
    const [report] = await client.reports.profitability(period());
    const overview = await client.reports.overview(period());
    const net = confirmed.totalAmount;

    expect(lines.find((line) => line.id === first.id)).toMatchObject({
      exchangeRate: 0.285,
      actualExchangeRate: 0.555,
      plannedTotal: 29,
      actualTotal: 56,
      costVariance: 27,
    });
    expect(report).toMatchObject({
      plannedCost: 58,
      actualCost: 99,
      plannedMargin: net - 58,
      actualMargin: net - 99,
      costVariance: 41,
    });
    expect(overview.money).toMatchObject([{ plannedMargin: net - 58, actualMargin: net - 99 }]);
    expect(await client.bookings.get({ id: booking.id })).toEqual(before);
  });

  it('warns on historical shared and parity rates without inventing an actual rate', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const legacy = {
      orgId: org,
      departureId: departure.id,
      currency: 'USD',
      category: 'other' as const,
      createdBy: 'member',
      plannedQuantity: 1,
      plannedUnitCost: 100,
    };

    await withOrg(org, async (tx) => {
      await tx.insert(costs).values([
        { ...legacy, id: 'legacy-parity' },
        {
          ...legacy,
          id: 'legacy-shared',
          exchangeRate: 2,
          status: 'recorded',
          actualQuantity: 1,
          actualUnitCost: 125,
        },
        { ...legacy, id: 'legacy-domestic', currency: 'MNT' },
      ]);
    });

    expect(await client.costs.list({ departureId: departure.id })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'legacy-parity', plannedTotal: 100, fxReviewRequired: true }),
        expect.objectContaining({
          id: 'legacy-shared',
          plannedTotal: 200,
          actualTotal: 250,
          actualExchangeRate: null,
          fxReviewRequired: true,
        }),
        expect.objectContaining({
          id: 'legacy-domestic',
          plannedTotal: 100,
          fxReviewRequired: false,
        }),
      ]),
    );
    expect(await client.reports.profitability(period())).toMatchObject([{ fxReviewCosts: 2 }]);
    await expect(client.costs.approve({ id: 'legacy-shared' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const verified = await client.costs.updatePlanned({
      id: 'legacy-parity',
      exchangeRate: 2.5,
      ...usdToMnt,
    });

    expect(verified).toMatchObject({ plannedTotal: 250, fxReviewRequired: false });
  });

  it('keeps cost lines and FX reviews inside the tenant and existing finance permissions', async () => {
    const org = newOrg();
    const owner = clientAs(org);

    const reader = clientAs(
      org,
      ALL.filter((permission) => permission !== PERMISSIONS.costView),
    );

    const outsider = clientAs(newOrg());
    const { departure } = await openDeparture(owner);

    const line = await owner.costs.addPlanned({
      departureId: departure.id,
      quantity: 1,
      unitCost: 100,
      currency: 'USD',
      exchangeRate: 2,
    });

    await expect(reader.costs.list({ departureId: departure.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      reader.costs.updatePlanned({ id: line.id, exchangeRate: 3 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(reader.reports.profitability(period())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await reader.reports.overview(period())).money).toBeNull();
    await expect(
      outsider.costs.updatePlanned({ id: line.id, exchangeRate: 3 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await outsider.reports.profitability(period())).toEqual([]);
  });
});
