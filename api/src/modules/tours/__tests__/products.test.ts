import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { deliver, runLinkJob, serveApi } from '#/test/core-http.ts';
import {
  addProduct,
  coreProducts,
  editProduct,
  removeProduct,
  setCoreDown,
} from '#/test/fake-core.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const lake = { name: 'Lake Khuvsgul', durationDays: 2, currency: 'MNT' };

describe('each tour is a core product', () => {
  it('makes one service product with the tour name and code', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const tour = await client.tours.create({ ...lake, code: 'K1', description: 'Taiga' });

    expect(coreProducts(org)).toMatchObject([
      {
        id: tour.productId,
        kind: 'service',
        name: 'Lake Khuvsgul',
        code: 'K1',
        description: 'Taiga',
        currency: 'MNT',
      },
    ]);
  });

  it('picks the next code when another erxes product has the generated one', async () => {
    const org = newOrg();
    const client = clientAs(org);

    addProduct(org, { name: 'Lake cruise', code: 'LAKE2' });

    const tour = await client.tours.create(lake);
    const copy = await client.tours.duplicate({ id: tour.id, name: 'Lake Khuvsgul' });

    const [first, second] = await Promise.all([
      client.tours.create({ ...lake, name: 'Altai eagles' }),
      client.tours.create({ ...lake, name: 'Altai eagles' }),
    ]);

    expect([tour.code, copy.code]).toEqual(['LAKE2-2', 'LAKE2-3']);
    expect(new Set([first.code, second.code])).toEqual(new Set(['ALTAI2', 'ALTAI2-2']));
    await expect(client.tours.create({ ...lake, code: 'lake2' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another product in erxes uses this code',
    });
  });

  it('saves no tour while core products are down', async () => {
    const org = newOrg();
    const client = clientAs(org);

    setCoreDown(org, 'products', true);

    await expect(client.tours.create({ ...lake, code: 'K1' })).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    await expect(client.tours.list({})).resolves.toMatchObject({ items: [] });
  });

  it('refuses a code another product in erxes has, and adopts its own leftover', async () => {
    const org = newOrg();
    const client = clientAs(org);

    addProduct(org, { name: 'Gobi tee', code: 'GOBI', plugins: ['ecom'] });

    await expect(client.tours.create({ ...lake, code: 'gobi' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another product in erxes uses this code',
    });

    const leftover = addProduct(org, { name: 'Lake', code: 'K2', plugins: ['tms'] });
    const tour = await client.tours.create({ ...lake, code: 'K2' });

    expect(tour.productId).toBe(leftover.id);
    expect(coreProducts(org)).toHaveLength(2);
    expect(coreProducts(org).find((product) => product.id === leftover.id)?.name).toBe(
      'Lake Khuvsgul',
    );
    await expect(client.tours.list({})).resolves.toMatchObject({ items: [{ id: tour.id }] });
  });

  it("refuses another tour's code before asking core", async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.tours.create({ ...lake, code: 'K1' });

    await expect(client.tours.create({ ...lake, code: 'k1' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another tour has this code',
    });
    expect(coreProducts(org)).toHaveLength(1);
  });

  it('renames, archives and restores the product with the tour, and duplicates it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, code: 'K1' });
    const productOf = (id: string | null) => coreProducts(org).find((product) => product.id === id);

    await client.tours.update({ id: tour.id, name: 'Khuvsgul by boat', code: 'K1B' });
    expect(productOf(tour.productId)).toMatchObject({ name: 'Khuvsgul by boat', code: 'K1B' });

    await client.tours.setStatus({ id: tour.id, status: 'archived' });
    expect(productOf(tour.productId)).toMatchObject({ status: 'archived' });

    await client.tours.setStatus({ id: tour.id, status: 'draft' });
    expect(productOf(tour.productId)).toMatchObject({ status: 'active' });

    const copy = await client.tours.duplicate({ id: tour.id, code: 'K1C', name: 'Copy' });

    expect(copy.productId).not.toBe(tour.productId);
    expect(productOf(copy.productId)).toMatchObject({ name: 'Copy', code: 'K1C' });
  });

  it('takes an update about a product core has since deleted as nothing to do', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, code: 'K1' });

    removeProduct(org, tour.productId ?? '');

    expect((await deliver(org, 'core.product.updated', tour.productId ?? '')).status).toBe(204);
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({
      name: 'Lake Khuvsgul',
    });
  });

  it('keeps the tour unchanged when core refuses the new code', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, code: 'K1' });

    addProduct(org, { code: 'TEE', plugins: ['ecom'] });

    await expect(client.tours.update({ id: tour.id, code: 'TEE' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another product in erxes uses this code',
    });
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({ code: 'K1' });
  });
});

describe('core product events', () => {
  it('shows a name changed in core, and refuses a forged delivery', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, code: 'K1' });
    const productId = tour.productId ?? '';

    editProduct(org, productId, { name: 'Khuvsgul in winter', description: 'Ice' });

    expect((await deliver(org, 'core.product.updated', productId, {}, 'forged')).status).toBe(401);
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({
      name: 'Lake Khuvsgul',
    });
    expect((await deliver(org, 'core.product.updated', productId)).status).toBe(204);
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({
      name: 'Khuvsgul in winter',
      description: 'Ice',
    });
  });

  it("keeps the tour's code when core's new code is another tour's", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await client.tours.create({ ...lake, code: 'K1' });
    const second = await client.tours.create({ ...lake, code: 'K2' });

    editProduct(org, second.productId ?? '', { name: 'Renamed', code: 'K1' });

    expect((await deliver(org, 'core.product.updated', second.productId ?? '')).status).toBe(204);
    await expect(client.tours.get({ id: second.id })).resolves.toMatchObject({
      name: 'Renamed',
      code: 'K2',
    });
    await expect(client.tours.get({ id: first.id })).resolves.toMatchObject({ code: 'K1' });
  });
});

describe('paying for a tour', () => {
  it("sends one invoice line with the tour's product", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', phone: '99001122' }],
    });

    await client.payments.request({ bookingId: booking.id, amount: 300_000 });

    expect(coreInvoices(org)).toMatchObject([
      {
        amount: 300_000,
        lines: [
          {
            productId: tour.productId,
            name: `Gobi in three days · ${booking.number}`,
            quantity: 1,
            unitPrice: 300_000,
            amount: 300_000,
          },
        ],
      },
    ]);
  });
});

describe('tours made before tours were core products', () => {
  it('get their product when the link job runs', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const old = { orgId: org, durationDays: 2, currency: 'MNT', createdBy: 'someone' };

    const [open, archived] = await withOrg(org, (tx) =>
      tx
        .insert(tours)
        .values([
          { ...old, code: 'OLD1', name: 'Old lake' },
          { ...old, code: 'OLD2', name: 'Old Gobi', status: 'archived' as const },
        ])
        .returning({ id: tours.id }),
    );

    await expect(client.tours.get({ id: open?.id ?? '' })).resolves.toMatchObject({
      name: 'Old lake',
      productId: null,
    });
    expect((await runLinkJob(org, 'forged')).status).toBe(401);
    expect((await runLinkJob(org)).status).toBe(204);

    const lakeProduct = coreProducts(org).find((product) => product.code === 'OLD1');
    const gobiProduct = coreProducts(org).find((product) => product.code === 'OLD2');

    expect(coreProducts(org)).toHaveLength(2);
    expect(lakeProduct).toMatchObject({ name: 'Old lake', status: 'active' });
    expect(gobiProduct).toMatchObject({ name: 'Old Gobi', status: 'archived' });
    await expect(client.tours.get({ id: open?.id ?? '' })).resolves.toMatchObject({
      productId: lakeProduct?.id,
    });
    await expect(client.tours.get({ id: archived?.id ?? '' })).resolves.toMatchObject({
      productId: gobiProduct?.id,
    });
  });
});
