import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addCompany, addCustomer } from '#/test/fake-core.ts';
import { ALL, auditOf, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const withoutPersonal = ALL.filter((action) => action !== PERMISSIONS.passengerPersonal);

describe("a core customer's travel details", () => {
  it('keeps a passport typed on the customer and shows it on their next booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const saraa = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99445566' });

    await expect(client.customers.travel({ customerId: saraa.id })).resolves.toMatchObject({
      customerId: saraa.id,
      documentNumber: '',
    });

    await client.customers.saveTravel({
      customerId: saraa.id,
      documentType: 'Passport',
      documentNumber: 'E1234567',
      nationality: 'MN',
      dietaryRequirements: 'Vegetarian',
    });

    await expect(client.customers.travel({ customerId: saraa.id })).resolves.toMatchObject({
      documentNumber: 'E1234567',
      nationality: 'MN',
      dietaryRequirements: 'Vegetarian',
    });

    const { departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ customerId: saraa.id }],
    });

    const detail = await client.bookings.get({ id: booking.id });

    expect(detail.passengers[0]).toMatchObject({ documentNumber: 'E1234567', firstName: 'Saraa' });
    expect((await auditOf(org)).map((entry) => entry.action)).toContain(
      'tms.customer.travel_changed',
    );
  });

  it('is only for members allowed passports, and only in their organisation', async () => {
    const org = newOrg();
    const saraa = addCustomer(org, { firstName: 'Saraa' });

    await clientAs(org).customers.saveTravel({ customerId: saraa.id, documentNumber: 'E1' });

    const other = clientAs(newOrg());

    await expect(other.customers.travel({ customerId: saraa.id })).resolves.toMatchObject({
      documentNumber: '',
    });
    await expect(
      other.customers.saveTravel({ customerId: saraa.id, documentNumber: 'E2' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

    const viewer = clientAs(org, withoutPersonal);

    await expect(viewer.customers.travel({ customerId: saraa.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      viewer.customers.saveTravel({ customerId: saraa.id, documentNumber: 'E3' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe("a customer's and a company's records", () => {
  it('lists the bookings a customer travels on, not only the ones they booked', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const od = addCustomer(org, { firstName: 'Od' });

    const booking = await client.bookings.create({
      departureId: departure.id,
      contactName: 'Bat Dorj',
      contactPhone: '99001122',
      passengers: [{ firstName: 'Bat', lastName: 'Dorj' }, { customerId: od.id }],
    });

    await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Tuya' }],
    });

    await expect(client.bookings.list({ customerId: od.id })).resolves.toMatchObject({
      items: [{ id: booking.id }],
    });
    await expect(clientAs(newOrg()).bookings.list({ customerId: od.id })).resolves.toMatchObject({
      items: [],
    });
  });

  it("finds the supplier a company is, and nobody else's", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const camp = addCompany(org, { primaryName: 'Gobi Camp' });
    const supplier = await client.suppliers.create({ companyId: camp.id });

    await client.suppliers.create({ name: 'Steppe Tours' });

    await expect(client.suppliers.list({ companyId: camp.id })).resolves.toMatchObject({
      items: [{ id: supplier.id }],
    });
    await expect(clientAs(newOrg()).suppliers.list({ companyId: camp.id })).resolves.toMatchObject({
      items: [],
    });
  });

  it('reads one resource of its own organisation', async () => {
    const org = newOrg();
    const client = clientAs(org);
    await client.resources.create({ type: 'driver', name: 'Dorj' });
    const guide = await client.resources.create({ type: 'guide', name: 'Bat' });

    await expect(client.resources.get({ id: guide.id })).resolves.toMatchObject({ name: 'Bat' });
    await expect(clientAs(newOrg()).resources.get({ id: guide.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
