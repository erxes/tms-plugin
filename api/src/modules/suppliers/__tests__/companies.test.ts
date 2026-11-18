import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { deliver, runLinkJob, serveApi } from '#/test/core-http.ts';
import {
  addCompany,
  coreCompanies,
  editCompany,
  removeCompany,
  setCoreDown,
} from '#/test/fake-core.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';

serveApi();

const addNight = (client: Client, supplierId: string, name: string) =>
  client.suppliers.addService({ supplierId, name, unitCost: 100_000, currency: 'MNT' });

describe('each supplier is a core company', () => {
  it('makes a core company from a typed name, phone and email', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const supplier = await client.suppliers.create({
      name: 'Gobi Camp',
      phone: '99112233',
      email: 'camp@example.com',
      type: 'Hotel',
    });

    expect(coreCompanies(org)).toMatchObject([
      {
        id: supplier.companyId,
        primaryName: 'Gobi Camp',
        primaryPhone: '99112233',
        primaryEmail: 'camp@example.com',
      },
    ]);
    expect(supplier).toMatchObject({ name: 'Gobi Camp', phone: '99112233', type: 'Hotel' });
  });

  it('links a company that is already in erxes instead of making another', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const camp = addCompany(org, { primaryName: 'Gobi Camp', primaryPhone: '99112233' });
    const tours = addCompany(org, { primaryName: 'Steppe Tours' });

    const picked = await client.suppliers.create({ companyId: camp.id });
    const typed = await client.suppliers.create({ name: 'steppe tours' });

    expect(picked).toMatchObject({ companyId: camp.id, name: 'Gobi Camp', phone: '99112233' });
    expect(typed).toMatchObject({ companyId: tours.id, name: 'Steppe Tours' });
    expect(coreCompanies(org)).toHaveLength(2);
  });

  it('refuses the same company twice', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const camp = addCompany(org, { primaryName: 'Gobi Camp' });

    await client.suppliers.create({ companyId: camp.id });

    await expect(client.suppliers.create({ companyId: camp.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'This company is already a supplier',
    });
    await expect(client.suppliers.create({ name: 'GOBI CAMP' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'This company is already a supplier',
    });
    expect((await client.suppliers.list({})).items).toHaveLength(1);
  });

  it('saves no supplier while core companies are down', async () => {
    const org = newOrg();
    const client = clientAs(org);

    setCoreDown(org, 'companies', true);

    await expect(client.suppliers.create({ name: 'Gobi Camp' })).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    expect((await client.suppliers.list({})).items).toHaveLength(0);
  });
});

describe('core company events', () => {
  it('shows a name changed in core, and refuses a forged delivery', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp' });
    const companyId = supplier.companyId ?? '';

    editCompany(org, companyId, { primaryName: 'Gobi Ger Camp', primaryPhone: '88001122' });

    expect((await deliver(org, 'core.company.updated', companyId, {}, 'forged')).status).toBe(401);
    await expect(client.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      name: 'Gobi Camp',
    });
    expect((await deliver(org, 'core.company.updated', companyId)).status).toBe(204);
    await expect(client.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      name: 'Gobi Ger Camp',
      phone: '88001122',
    });
  });

  it('takes an update about a company core has since deleted as nothing to do', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp' });
    const companyId = supplier.companyId ?? '';

    removeCompany(org, companyId);

    expect((await deliver(org, 'core.company.updated', companyId)).status).toBe(204);
    await expect(client.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      name: 'Gobi Camp',
    });
  });

  it('keeps the supplier with its own details when core deletes its company, and links no new one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp', phone: '88001122' });
    const companyId = supplier.companyId ?? '';

    await addNight(client, supplier.id, 'Ger night');
    removeCompany(org, companyId);

    expect((await deliver(org, 'core.company.deleted', companyId)).status).toBe(204);
    expect((await deliver(org, 'core.company.deleted', companyId)).status).toBe(204);
    expect((await runLinkJob(org)).status).toBe(204);

    expect(coreCompanies(org)).toEqual([]);
    await expect(client.suppliers.get({ id: supplier.id })).resolves.toMatchObject({
      companyId: null,
      name: 'Gobi Camp',
      phone: '88001122',
      services: [{ name: 'Ger night' }],
    });
    await expect(client.suppliers.list({ companyId })).resolves.toMatchObject({ items: [] });
  });

  it("leaves one supplier with both suppliers' services when core merges them", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const older = await client.suppliers.create({ name: 'Gobi Camp' });
    const newer = await client.suppliers.create({ name: 'Gobi Camp LLC' });

    await addNight(client, older.id, 'Ger night');
    await addNight(client, newer.id, 'Breakfast');

    const keptId = newer.companyId ?? '';

    editCompany(org, keptId, { primaryName: 'Gobi Camp Group' });
    removeCompany(org, older.companyId ?? '');

    expect(
      (await deliver(org, 'core.company.merged', keptId, { mergedIds: [older.companyId] })).status,
    ).toBe(204);

    const left = (await client.suppliers.list({})).items;

    expect(left).toMatchObject([{ id: older.id, companyId: keptId, name: 'Gobi Camp Group' }]);

    const { services } = await client.suppliers.get({ id: older.id });

    expect(services.map((service) => service.name).toSorted()).toEqual(['Breakfast', 'Ger night']);
  });
});

describe('suppliers made before suppliers were core companies', () => {
  it('get their company when the link job runs', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const [old] = await withOrg(org, (tx) =>
      tx
        .insert(suppliers)
        .values({ orgId: org, name: 'Old Camp', phone: '99887766' })
        .returning({ id: suppliers.id }),
    );

    await expect(client.suppliers.get({ id: old?.id ?? '' })).resolves.toMatchObject({
      name: 'Old Camp',
      companyId: null,
    });
    expect((await runLinkJob(org)).status).toBe(204);

    const [company] = coreCompanies(org);

    expect(company).toMatchObject({ primaryName: 'Old Camp', primaryPhone: '99887766' });
    await expect(client.suppliers.get({ id: old?.id ?? '' })).resolves.toMatchObject({
      companyId: company?.id,
      name: 'Old Camp',
    });
  });
});
