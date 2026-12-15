import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, newOrg, where } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

describe("the organisation's quotations", () => {
  it('lists every enquiry’s current versions newest first, by status or searched', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const saraa = await enquiryFor(client);
    const { draft: replaced } = await pricedDraft(client, saraa.id);

    await client.quotations.issue({ id: replaced.id });

    const revised = await client.quotations.revise({ id: replaced.id });

    await client.quotations.issue({ id: revised.id });

    const bold = await enquiryFor(client, {
      contactName: 'Bold Bat',
      contactPhone: '+97688001122',
    });

    const draft = await client.quotations.create({ enquiryId: bold.id, label: 'Steppe' });

    const all = await client.quotations.listAll({
      filter: where('subject.status', 'superseded', 'neq'),
    });

    expect(all.items.map((row) => [row.contactName, row.version, row.status])).toEqual([
      ['Bold Bat', 1, 'draft'],
      ['Saraa Bold', 2, 'issued'],
    ]);
    expect(all.items[0]).toMatchObject({
      id: draft.id,
      enquiryId: bold.id,
      enquiryNumber: bold.number,
      currency: draft.currency,
    });

    expect(
      (await client.quotations.listAll({ filter: where('subject.status', 'issued') })).items,
    ).toEqual([expect.objectContaining({ id: revised.id })]);
    expect(
      (await client.quotations.listAll({ filter: where('subject.status', 'superseded') })).items,
    ).toEqual([expect.objectContaining({ id: replaced.id })]);
    expect((await client.quotations.listAll({ search: 'bat' })).items).toEqual([
      expect.objectContaining({ id: draft.id }),
    ]);

    const filter = where('subject.status', 'superseded', 'neq');
    const first = await client.quotations.listAll({ limit: 1, filter });

    const next = await client.quotations.listAll({
      limit: 1,
      filter,
      cursor: first.nextCursor ?? '',
    });

    expect([...first.items, ...next.items].map((row) => row.id)).toEqual([draft.id, revised.id]);
    expect(next.nextCursor).toBeNull();

    await expect(clientAs(newOrg()).quotations.listAll({})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(clientAs(org, [PERMISSIONS.view]).quotations.listAll({})).rejects.toMatchObject({
      status: 403,
    });
  });
});
