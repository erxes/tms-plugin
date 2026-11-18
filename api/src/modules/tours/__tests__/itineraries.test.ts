import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import type { Tx } from '#/db/client.ts';
import { itineraries } from '#/db/schema/catalog.ts';
import { clientAs, newOrg, racing } from '#/test/helpers.ts';

const days = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    dayNumber: index + 1,
    title: `Day ${index + 1}`,
  }));

describe('itinerary versions', () => {
  it('keeps a published itinerary when saving its draft races the publishing', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ name: 'Altai', durationDays: 2, currency: 'MNT' });
    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({ id: draft.id, days: days(2) });

    const publishing = (tx: Tx) =>
      tx
        .update(itineraries)
        .set({ status: 'published', publishedAt: new Date() })
        .where(eq(itineraries.id, draft.id));

    await expect(
      racing(org, publishing, () => client.itineraries.saveDays({ id: draft.id, days: [] })),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect((await client.itineraries.get({ id: draft.id })).days).toHaveLength(2);
  });

  it('keeps several entries on one day in order and names each supplier', async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create({ name: 'Khangai', durationDays: 2, currency: 'MNT' });
    const draft = await client.itineraries.createDraft({ tourId: tour.id });
    const camp = await client.suppliers.create({ name: 'Orkhon Camp' });

    const saved = await client.itineraries.saveDays({
      id: draft.id,
      days: [
        { dayNumber: 1, title: 'Kharkhorin', supplierId: camp.id },
        { dayNumber: 1, title: 'Erdene Zuu' },
        { dayNumber: 2, title: 'Orkhon falls' },
      ],
    });

    expect(saved.days).toMatchObject([
      { dayNumber: 1, title: 'Kharkhorin', supplierName: 'Orkhon Camp' },
      { dayNumber: 1, title: 'Erdene Zuu', supplierName: null },
      { dayNumber: 2, title: 'Orkhon falls' },
    ]);
    await expect(client.itineraries.publish({ id: draft.id })).resolves.toMatchObject({
      status: 'published',
    });
  });
});
