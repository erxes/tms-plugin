import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { ALL, clientAs, eventsOf, newOrg } from '#/test/helpers.ts';
import { enquiryFor } from '#/test/sales.ts';

const where = (path: string, value: string) =>
  JSON.stringify({ match: 'all', rules: [{ path, op: 'eq', value }] });

describe('enquiries', () => {
  it('numbers each enquiry and links its customer in core, finding the one with that phone', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const known = addCustomer(org, {
      firstName: 'Saraa',
      lastName: 'Bold',
      primaryPhone: '+97699112233',
    });

    const first = await enquiryFor(client);
    const second = await enquiryFor(client, { market: 'outbound', agencyName: 'Steppe Travel' });

    expect([first.number, second.number]).toEqual([1, 2]);
    expect(first).toMatchObject({
      customerId: known.id,
      contactName: 'Saraa Bold',
      status: 'new',
      adults: 2,
      children: 1,
      destinations: ['Gobi', 'Khongor dunes'],
    });
    expect(second.companyId).toEqual(expect.any(String));

    const events = await eventsOf(org);

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tms.enquiry.created', subject_id: known.id }),
    );
  });

  it('refuses an enquiry without a customer or a traveller, or a budget without a currency', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.enquiries.create({ market: 'domestic', contactName: '' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(enquiryFor(client, { adults: 0, children: 0 })).rejects.toThrow(
      'An enquiry is for at least one traveller',
    );
    await expect(enquiryFor(client, { budgetCurrency: null })).rejects.toThrow(
      'Give the budget a currency',
    );
  });

  it('moves through work, lost with a reason, and back', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);

    await expect(
      client.enquiries.setStatus({ id: enquiry.id, status: 'in_progress' }),
    ).resolves.toMatchObject({ status: 'in_progress' });
    await expect(client.enquiries.setStatus({ id: enquiry.id, status: 'lost' })).rejects.toThrow(
      'Say why the enquiry was lost',
    );
    await expect(
      client.enquiries.setStatus({ id: enquiry.id, status: 'lost', reason: 'Booked elsewhere' }),
    ).resolves.toMatchObject({ status: 'lost', lostReason: 'Booked elsewhere' });
    await expect(
      client.enquiries.setStatus({ id: enquiry.id, status: 'in_progress' }),
    ).resolves.toMatchObject({ status: 'in_progress', lostReason: '' });
  });

  it('changes the trip and its assignee, and keeps its rules on every edit', async () => {
    const client = clientAs(newOrg());
    const enquiry = await enquiryFor(client);

    await expect(
      client.enquiries.update({
        id: enquiry.id,
        assignedTo: 'user-sales',
        flexibleDates: true,
        durationDays: 5,
        infants: 1,
      }),
    ).resolves.toMatchObject({ assignedTo: 'user-sales', durationDays: 5, infants: 1 });
    await expect(
      client.enquiries.update({ id: enquiry.id, travelUntil: '2020-01-01' }),
    ).rejects.toThrow('The trip ends on or after it starts');
  });

  it('finds enquiries by search, status and market', async () => {
    const client = clientAs(newOrg());
    const gobi = await enquiryFor(client);

    const altai = await enquiryFor(client, {
      market: 'domestic',
      destinations: ['Altai'],
      contactName: 'Tuya',
      contactPhone: '+97688001122',
    });

    expect((await client.enquiries.list({ search: 'altai' })).items).toMatchObject([
      { id: altai.id },
    ]);
    expect(
      (await client.enquiries.list({ filter: where('subject.market', 'inbound') })).items,
    ).toMatchObject([{ id: gobi.id }]);
    expect((await client.enquiries.list({ search: `E-${gobi.number}` })).items).toHaveLength(1);
  });

  it("shows another organisation's enquiry to no one, and changing one needs its permission", async () => {
    const org = newOrg();
    const enquiry = await enquiryFor(clientAs(org));
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.enquiryView]);

    await expect(clientAs(newOrg()).enquiries.get({ id: enquiry.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(viewer.enquiries.get({ id: enquiry.id })).resolves.toMatchObject({
      id: enquiry.id,
    });
    await expect(
      viewer.enquiries.update({ id: enquiry.id, notes: 'Call back' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.enquiryView),
      ).enquiries.list({}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
