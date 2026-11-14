import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('resources, suppliers and costing', () => {
  it('refuses a resource booked twice at the same time, and a vehicle too small', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);

    const overlapping = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(31),
      capacity: 10,
    });

    const later = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(40),
      capacity: 10,
    });

    const guide = await client.resources.create({
      type: 'guide',
      name: 'Bold',
      languages: ['en', 'mn'],
    });

    const van = await client.resources.create({ type: 'vehicle', name: 'Van 12', capacity: 2 });

    await client.assignments.assign({
      departureId: departure.id,
      resourceId: guide.id,
      role: 'Lead guide',
    });
    await expect(
      client.assignments.assign({ departureId: overlapping.id, resourceId: guide.id }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { code: 'RESOURCE_CONFLICT', departureId: departure.id },
    });
    await expect(
      client.assignments.assign({ departureId: later.id, resourceId: guide.id }),
    ).resolves.toMatchObject({
      resourceName: 'Bold',
      departureCode: later.code,
    });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    await client.bookings.confirm({ id: booking.id });
    await expect(
      client.assignments.assign({ departureId: departure.id, resourceId: van.id }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('costs a departure from approved suppliers and reports its margin', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10, 1);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp', type: 'accommodation' });

    const service = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Ger night',
      category: 'accommodation',
      unit: 'per_night',
      unitCost: 100_000,
      currency: 'MNT',
    });

    await expect(
      client.costs.addPlanned({ departureId: departure.id, serviceId: service.id, quantity: 4 }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const night = await client.costs.addPlanned({
      departureId: departure.id,
      serviceId: service.id,
      quantity: 4,
    });

    const fuel = await client.costs.addPlanned({
      departureId: departure.id,
      category: 'transport',
      description: 'Fuel',
      quantity: 1,
      unitCost: 50,
      currency: 'USD',
      exchangeRate: 3450,
    });

    expect(night).toMatchObject({
      category: 'accommodation',
      description: 'Ger night',
      plannedTotal: 400_000,
      actualTotal: null,
    });
    expect(fuel.plannedTotal).toBe(172_500);
    await expect(
      client.costs.recordActual({ id: night.id, actualQuantity: 5, actualUnitCost: 100_000 }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
      channel: 'agent',
      commissionPercent: 10,
    });

    await client.bookings.confirm({ id: booking.id });
    const checklist = await client.tasks.addChecklist({ departureId: departure.id });

    for (const task of checklist) await client.tasks.update({ id: task.id, status: 'completed' });

    await client.operations.markReady({ id: departure.id });
    await client.departures.start({ id: departure.id });
    await client.costs.recordActual({ id: night.id, actualQuantity: 5, actualUnitCost: 100_000 });
    await expect(client.costs.approve({ id: fuel.id })).rejects.toMatchObject({ code: 'CONFLICT' });
    await client.costs.approve({ id: night.id });
    await expect(client.costs.remove({ id: night.id })).rejects.toMatchObject({ code: 'CONFLICT' });

    const [row] = await client.reports.profitability({ from: daysFromNow(0), to: daysFromNow(2) });

    // Revenue 2,000,000 less 10% commission, less 500,000 actual for the camp and 172,500 planned for fuel.
    expect(row).toMatchObject({
      revenue: 2_000_000,
      commission: 200_000,
      plannedCost: 572_500,
      actualCost: 500_000,
      cost: 672_500,
      margin: 1_127_500,
      passengers: 2,
    });

    const overview = await client.reports.overview({ from: daysFromNow(0), to: daysFromNow(2) });

    expect(overview).toMatchObject({
      departures: 1,
      passengers: 2,
      money: [{ currency: 'MNT', margin: 1_127_500 }],
    });
  });

  it('keeps money out of the overview for members who may not see costs', async () => {
    const org = newOrg();
    const viewer = clientAs(org, [PERMISSIONS.view], 'viewer');

    await expect(
      viewer.reports.overview({ from: daysFromNow(0), to: daysFromNow(30) }),
    ).resolves.toMatchObject({ money: null });
    await expect(
      viewer.reports.profitability({ from: daysFromNow(0), to: daysFromNow(30) }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('changes only what an edit of a resource, a supplier, a service or a task sends', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const guide = await client.resources.create({
      type: 'guide',
      name: 'Bold',
      languages: ['en', 'mn'],
      costRate: 80_000,
      currency: 'MNT',
    });

    await expect(
      client.resources.update({ id: guide.id, status: 'inactive' }),
    ).resolves.toMatchObject({ languages: ['en', 'mn'], costRate: 80_000, currency: 'MNT' });

    const supplier = await client.suppliers.create({
      name: 'Gobi Camp',
      type: 'accommodation',
      phone: '70110000',
      rating: 4,
    });

    await expect(
      client.suppliers.update({ id: supplier.id, contactName: 'Saraa' }),
    ).resolves.toMatchObject({ type: 'accommodation', phone: '70110000', rating: 4 });

    const service = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Ger night',
      category: 'accommodation',
      unit: 'per_night',
      unitCost: 100_000,
      currency: 'MNT',
    });

    await expect(
      client.suppliers.updateService({ id: service.id, unitCost: 120_000 }),
    ).resolves.toMatchObject({ unitCost: 120_000, category: 'accommodation', unit: 'per_night' });

    const task = await client.tasks.create({
      departureId: departure.id,
      title: 'Brief the driver',
      kind: 'during',
      required: true,
    });

    await expect(
      client.tasks.update({ id: task.id, status: 'in_progress' }),
    ).resolves.toMatchObject({ status: 'in_progress', kind: 'during', required: true });
  });
});
