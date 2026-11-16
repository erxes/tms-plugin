import type * as Sdk from '@erxes/plugin-sdk';
import { DeliveredEvent } from '@erxes/plugin-sdk';
import { eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { createApp } from '#/server.ts';
import { addCustomer, coreCustomers, editCustomer, setCustomersDown } from '#/test/fake-core.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const { PluginJobDelivery } = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreEvent: (authorization: string | null | undefined, body: string) =>
      authorization === 'Bearer core'
        ? Promise.resolve(sdk.DeliveredEvent.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
    verifyCoreJob: (authorization: string | null | undefined, body: string) =>
      authorization === 'Bearer core'
        ? Promise.resolve(PluginJobDelivery.parse(JSON.parse(body)))
        : Promise.reject(new Error('invalid signature')),
  };
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}/api`;
});

afterAll(() => {
  server.close();
});

const post = (path: string, body: unknown, token = 'core') =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

let serial = 0;

const deliver = (
  orgId: string,
  type: string,
  customerId: string,
  payload: Record<string, unknown> = {},
  token = 'core',
) => {
  serial += 1;

  const at = new Date().toISOString();
  const id = `event-${serial}`;

  return post(
    '/events',
    DeliveredEvent.parse({
      id,
      type,
      organizationId: orgId,
      createdAt: at,
      data: {
        id,
        source: 'core',
        type,
        version: 1,
        payload,
        summary: null,
        link: null,
        subjectType: 'customer',
        subjectId: customerId,
        entityType: 'customer',
        entityId: customerId,
        actorType: 'user',
        actorId: 'someone',
        occurredAt: at,
        createdAt: at,
      },
    }),
    token,
  );
};

const runLinkJob = (orgId: string, token = 'core') =>
  post(
    '/jobs/customers.link',
    { jobId: `job-${orgId}`, orgId, name: 'customers.link', attempt: 1, payload: {} },
    token,
  );

describe('booking customers', () => {
  it('links the core customer who has the phone instead of making another', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const saraa = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99445566' });

    const booking = await client.bookings.create({
      departureId: departure.id,
      contactName: 'S. Bold',
      contactPhone: '99445566',
      passengers: [{ firstName: 'Saraa', phone: '99445566' }, { firstName: 'Od' }],
    });

    expect(booking.customerId).toBe(saraa.id);
    expect(coreCustomers(org)).toHaveLength(2);
    expect(new Set(coreCustomers(org).map((customer) => customer.firstName))).toEqual(
      new Set(['Od', 'Saraa']),
    );

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail).toMatchObject({ customerName: 'Saraa', customerPhone: '99445566' });
    expect(detail.passengers.map((passenger) => passenger.customerId)).toEqual([
      saraa.id,
      coreCustomers(org).find((customer) => customer.firstName === 'Od')?.id,
    ]);
    await expect(client.bookings.list({ search: 'saraa' })).resolves.toMatchObject({
      items: [{ id: booking.id }],
    });
  });

  it('books for the first passenger when no one else is named', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Tuya', email: 'tuya@example.com' }, { firstName: 'Od' }],
    });

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.customerId).toBe(detail.passengers[0]?.customerId);
    expect(detail).toMatchObject({ customerName: 'Tuya', customerEmail: 'tuya@example.com' });
  });

  it('makes one customer of a booker who also travels', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      contactName: 'Bat Dorj',
      passengers: [{ firstName: 'bat', lastName: 'Dorj' }, { firstName: 'Od' }],
    });

    const detail = await client.bookings.get({ id: booking.id });

    expect(coreCustomers(org)).toHaveLength(2);
    expect(detail.passengers[0]?.customerId).toBe(booking.customerId);
    expect(detail.passengers[1]?.customerId).not.toBe(booking.customerId);
  });

  it("keeps a traveller's passport for their next trip", async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    const first = await client.bookings.create({
      departureId: departure.id,
      passengers: [
        { firstName: 'Bat', phone: '99001122', documentNumber: 'E1234567', nationality: 'MN' },
      ],
    });

    const again = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', phone: '99001122' }],
    });

    const byPassport = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', documentNumber: 'E1234567' }],
    });

    const travellers = await Promise.all(
      [first, again, byPassport].map(
        async ({ id }) => (await client.bookings.get({ id })).passengers[0],
      ),
    );

    expect(new Set(travellers.map((traveller) => traveller?.customerId)).size).toBe(1);
    expect(travellers[1]).toMatchObject({ documentNumber: 'E1234567', nationality: 'MN' });
  });

  it('saves nothing while core does not answer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 4);

    setCustomersDown(org, true);

    await expect(
      client.bookings.create({
        departureId: departure.id,
        passengers: [{ firstName: 'Bat', phone: '99001122' }],
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      availableSeats: 4,
    });
  });
});

describe('core customer events', () => {
  it('shows a name changed in core, and refuses a forged delivery', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', phone: '99001122' }],
    });

    const customerId = booking.customerId ?? '';

    editCustomer(org, customerId, { firstName: 'Batbold', lastName: 'Dorj' });

    expect((await deliver(org, 'core.customer.updated', customerId, {}, 'forged')).status).toBe(
      401,
    );
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      customerName: 'Bat',
    });
    expect((await deliver(org, 'core.customer.updated', customerId)).status).toBe(204);
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      customerName: 'Batbold Dorj',
      passengers: [{ firstName: 'Batbold', lastName: 'Dorj' }],
    });
  });

  it("moves a merged customer's bookings and passport to the kept one", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const kept = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99445566' });

    const theirs = await client.bookings.create({
      departureId: departure.id,
      customerId: kept.id,
      passengers: [{ customerId: kept.id }],
    });

    const duplicate = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Sara', email: 'sara@example.com', documentNumber: 'E7654321' }],
    });

    expect(duplicate.customerId).not.toBe(kept.id);
    expect(
      (
        await deliver(org, 'core.customer.merged', kept.id, {
          mergedIds: [duplicate.customerId],
        })
      ).status,
    ).toBe(204);

    const { items } = await client.bookings.list({ customerId: kept.id });

    expect(new Set(items.map((item) => item.id))).toEqual(new Set([theirs.id, duplicate.id]));
    await expect(client.bookings.get({ id: duplicate.id })).resolves.toMatchObject({
      customerName: 'Saraa',
      passengers: [{ customerId: kept.id, firstName: 'Saraa', documentNumber: 'E7654321' }],
    });
  });
});

describe('contacts typed before customers moved to core', () => {
  it('become core customers when the link job runs', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Placeholder' }, { firstName: 'Placeholder' }],
    });

    await withOrg(org, async (tx) => {
      await tx
        .update(bookings)
        .set({ customerId: null, typedName: 'Bat Dorj', typedPhone: '99001122' })
        .where(eq(bookings.id, booking.id));
      await tx
        .update(passengers)
        .set({
          customerId: null,
          typedFirstName: 'Bat',
          typedLastName: 'Dorj',
          typedPhone: '99001122',
          typedDocumentNumber: 'E1234567',
        })
        .where(eq(passengers.bookingId, booking.id));
      await tx.delete(customers).where(isNotNull(customers.customerId));
    });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      customerId: null,
      customerName: 'Bat Dorj',
      customerPhone: '99001122',
      passengers: [
        { customerId: null, firstName: 'Bat', lastName: 'Dorj', documentNumber: 'E1234567' },
        { customerId: null, firstName: 'Bat' },
      ],
    });
    await expect(client.bookings.list({ search: 'bat dorj' })).resolves.toMatchObject({
      items: [{ id: booking.id }],
    });
    expect((await runLinkJob(org, 'forged')).status).toBe(401);
    expect((await runLinkJob(org)).status).toBe(204);
    expect((await runLinkJob(org)).status).toBe(204);

    const linked = await client.bookings.get({ id: booking.id });
    const bat = coreCustomers(org).find((customer) => customer.primaryPhone === '99001122');

    expect(bat).toMatchObject({ firstName: 'Bat', lastName: 'Dorj' });
    expect(linked).toMatchObject({
      customerId: bat?.id,
      customerName: 'Bat Dorj',
      passengers: [
        { customerId: bat?.id, firstName: 'Bat', documentNumber: 'E1234567' },
        { customerId: bat?.id },
      ],
    });
  });
});
