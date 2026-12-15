import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addFile } from '#/test/fake-files.ts';
import { type Client, newOrg } from '#/test/helpers.ts';
import { shop, usePortalApi } from './portal.ts';

// A website's destinations: each with the organisation's own picture and words when it has them.

const { at, call } = usePortalApi();

const Facets = z.object({
  destinations: z.array(
    z.object({
      value: z.string(),
      count: z.int(),
      picture: z.string().nullable(),
      description: z.string(),
    }),
  ),
});

const openImage = (url: string) =>
  fetch(`${at.origin}${new URL(url).pathname}`, { redirect: 'manual' });

/** A published tour to `places`, listed on the channel. */
const tourTo = async (client: Client, channelId: string, places: string[]) => {
  const tour = await client.tours.create({
    name: 'Lake tour',
    durationDays: 2,
    market: 'domestic',
    currency: 'MNT',
    description: 'A synthetic tour for the destination tests.',
    destinations: places,
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({
    id: draft.id,
    days: [1, 2].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
  });
  await client.itineraries.publish({ id: draft.id });
  await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 500_000 });
  await client.tours.setStatus({ id: tour.id, status: 'published' });
  await client.listings.save({ channelId, tourId: tour.id });

  return tour;
};

describe('destinations on the website', () => {
  it("shows a destination's own picture and description, which its address serves", async () => {
    const { org, client, channel, key } = await shop();
    const picture = addFile(org);

    await tourTo(client, channel.id, ['Khuvsgul', 'Murun']);

    const [khuvsgul] = (await client.destinations.list({ search: 'Khuvsgul' })).items;
    const id = khuvsgul?.id ?? '';

    await client.destinations.update({
      id,
      imageId: picture.id,
      description: 'A deep blue lake in the north.',
    });

    const facets = Facets.parse((await call(key, 'GET', '/tours/facets')).body);
    const shown = facets.destinations.find((place) => place.value === 'Khuvsgul');
    const url = shown?.picture ?? '';

    expect(shown).toMatchObject({ count: 1, description: 'A deep blue lake in the north.' });
    expect(new URL(url).pathname).toBe(`/public/images/destinations/${org}/${id}/${picture.id}`);
    expect(facets.destinations.find((place) => place.value === 'Murun')).toMatchObject({
      picture: null,
      description: '',
    });
    expect((await openImage(url)).status).toBe(302);
    expect(
      (
        await fetch(`${at.origin}/public/images/destinations/${newOrg()}/${id}/${picture.id}`, {
          redirect: 'manual',
        })
      ).status,
    ).toBe(404);
  });

  it('keeps the published name after a rename until the tour is published again', async () => {
    const { client, channel, key } = await shop();
    const tour = await tourTo(client, channel.id, ['Khuvsgul']);
    const [khuvsgul] = (await client.destinations.list({ search: 'Khuvsgul' })).items;

    await client.destinations.update({ id: khuvsgul?.id ?? '', name: 'Khövsgöl' });

    expect(await client.tours.get({ id: tour.id })).toMatchObject({ destinations: ['Khövsgöl'] });
    expect(
      Facets.parse((await call(key, 'GET', '/tours/facets')).body).destinations.map(
        (place) => place.value,
      ),
    ).toContain('Khuvsgul');
  });
});
