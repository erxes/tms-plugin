import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { runLinkJob, serveApi } from '#/test/core-http.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

serveApi();

const lake = { name: 'Lake Khuvsgul', durationDays: 2, currency: 'MNT' };

/** Writes the retired free text, as tours saved before it was retired have it. */
const typed = (orgId: string, id: string, tourType: string) =>
  withOrg(orgId, (tx) => tx.update(tours).set({ tourType }).where(eq(tours.id, id)));

const stored = (orgId: string, id: string) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ tourType: tours.tourType, scheduling: tours.scheduling, market: tours.market })
      .from(tours)
      .where(eq(tours.id, id));

    return row;
  });

describe('the retired tour type', () => {
  it('moves to scheduling or market where it names one exactly, and stays otherwise', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const [asked, inbound, theme, clash, fixed] = await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((code) => client.tours.create({ ...lake, code })),
    );

    await typed(org, asked?.id ?? '', ' On_Request ');
    await typed(org, inbound?.id ?? '', 'Inbound');
    await typed(org, theme?.id ?? '', 'Adventure');
    await client.tours.update({ id: clash?.id ?? '', market: 'domestic' });
    await typed(org, clash?.id ?? '', 'outbound');
    await typed(org, fixed?.id ?? '', 'Хуваарьт');

    expect((await runLinkJob(org)).status).toBe(204);

    expect(await stored(org, asked?.id ?? '')).toEqual({
      tourType: '',
      scheduling: 'on_request',
      market: null,
    });
    expect(await stored(org, inbound?.id ?? '')).toEqual({
      tourType: '',
      scheduling: 'scheduled',
      market: 'inbound',
    });
    expect(await stored(org, theme?.id ?? '')).toMatchObject({ tourType: 'Adventure' });
    expect(await stored(org, clash?.id ?? '')).toEqual({
      tourType: 'outbound',
      scheduling: 'scheduled',
      market: 'domestic',
    });
    expect(await stored(org, fixed?.id ?? '')).toMatchObject({ tourType: '' });
  });

  it("moves once, so a member's later choice stays", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, code: 'k' });

    await typed(org, tour.id, 'on request');
    await runLinkJob(org);
    await client.tours.update({ id: tour.id, scheduling: 'scheduled' });
    await runLinkJob(org);

    expect(await stored(org, tour.id)).toMatchObject({ scheduling: 'scheduled', tourType: '' });
  });

  it('is no longer part of a tour as members see it', async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create(lake);

    expect(Object.keys(tour)).not.toContain('tourType');
    expect(tour).toMatchObject({ pricingMode: 'per_person', scheduling: 'scheduled' });
  });
});
