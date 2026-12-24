import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

describe('contracts and rates', () => {
  it('keeps supplier contracts and day rates from members without the permission', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const viewer = clientAs(
      org,
      ALL.filter(
        (action) => action !== PERMISSIONS.supplierContract && action !== PERMISSIONS.costView,
      ),
      'viewer',
    );

    const supplier = await client.suppliers.create({
      name: 'Gobi Camp',
      contractReference: 'C-2026-14',
      paymentTerms: '30 days',
    });

    const night = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Ger night',
      unitCost: 80_000,
      currency: 'MNT',
    });

    const van = await client.resources.create({
      type: 'vehicle',
      name: 'Van',
      costRate: 300_000,
      currency: 'MNT',
    });

    await expect(viewer.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      contractReference: '',
      paymentTerms: '',
      services: [{ name: 'Ger night', unitCost: null }],
    });
    await expect(viewer.suppliers.getService({ id: night.id })).resolves.toMatchObject({
      name: 'Ger night',
      unitCost: null,
    });
    await expect(client.suppliers.getService({ id: night.id })).resolves.toMatchObject({
      unitCost: 80_000,
    });
    await expect(clientAs(newOrg()).suppliers.getService({ id: night.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No such service',
    });
    await expect(viewer.suppliers.list({})).resolves.toMatchObject({
      items: [{ contractReference: '', paymentTerms: '' }],
    });
    await expect(viewer.resources.get({ id: van.id })).resolves.toMatchObject({ costRate: null });
    await expect(viewer.resources.list({})).resolves.toMatchObject({
      items: [{ id: van.id, costRate: null }],
    });
    await expect(
      viewer.suppliers.update({ id: supplier.id, paymentTerms: 'On arrival' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      viewer.suppliers.addService({
        supplierId: supplier.id,
        name: 'Lunch',
        unitCost: 1,
        currency: 'MNT',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.resources.update({ id: van.id, costRate: 1 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await viewer.suppliers.update({ id: supplier.id, serviceArea: 'South Gobi' });
    await expect(client.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      contractReference: 'C-2026-14',
      paymentTerms: '30 days',
      serviceArea: 'South Gobi',
      services: [{ unitCost: 80_000 }],
    });
  });

  it('saves a service edit that sends nothing as no change', async () => {
    const client = clientAs(newOrg());
    const supplier = await client.suppliers.create({ name: 'Gobi Camp' });

    const service = await client.suppliers.addService({
      supplierId: supplier.id,
      name: 'Ger night',
      unitCost: 80_000,
      currency: 'MNT',
    });

    await expect(client.suppliers.updateService({ id: service.id })).resolves.toMatchObject({
      name: 'Ger night',
      unitCost: 80_000,
    });
  });
});
