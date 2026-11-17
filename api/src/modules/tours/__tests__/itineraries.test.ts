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
});
