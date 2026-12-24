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
      label: z.string(),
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

  it('names destinations and categories in the language asked, and filters by their own name', async () => {
    const { client, channel, key } = await shop();
    const tour = await tourTo(client, channel.id, ['Хөвсгөл', 'Мөрөн']);

    await client.tours.update({ id: tour.id, category: 'Аялал' });
    await client.tours.publishChanges({ id: tour.id });

    const [lake] = (await client.destinations.list({ search: 'Хөвсгөл' })).items;
    const [category] = (await client.tourCategories.list({ search: 'Аялал' })).items;

    await client.destinations.update({
      id: lake?.id ?? '',
      description: 'Хөх нуур.',
      translations: { en: { name: 'Khuvsgul', description: 'A blue lake.' } },
    });
    await client.tourCategories.update({
      id: category?.id ?? '',
      translations: { en: { name: 'Journey' } },
    });

    const facets = await call(key, 'GET', '/tours/facets?language=en');

    expect(Facets.parse(facets.body).destinations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: 'Хөвсгөл',
          label: 'Khuvsgul',
          description: 'A blue lake.',
        }),
        // Not translated: its own name shows.
        expect.objectContaining({ value: 'Мөрөн', label: 'Мөрөн' }),
      ]),
    );
    expect(facets.body.categories).toContainEqual({ value: 'Аялал', label: 'Journey', count: 1 });

    const listed = await call(
      key,
      'GET',
      `/tours?language=en&destination=${encodeURIComponent('Хөвсгөл')}`,
    );

    expect(listed.body.items).toMatchObject([
      {
        id: tour.id,
        destinations: ['Khuvsgul', 'Мөрөн'],
        destination: 'Khuvsgul, Мөрөн',
        category: 'Journey',
      },
    ]);
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      destinations: ['Хөвсгөл', 'Мөрөн'],
      category: 'Аялал',
    });
    expect(
      Facets.parse((await call(key, 'GET', '/tours/facets')).body).destinations,
    ).toContainEqual(expect.objectContaining({ value: 'Хөвсгөл', label: 'Хөвсгөл' }));
  });

  it("keeps another channel's picture and description off the website", async () => {
    const { org, client, channel, key } = await shop();
    const other = await client.channels.create({ name: 'Another website' });

    await tourTo(client, channel.id, ['Khuvsgul']);

    const [khuvsgul] = (await client.destinations.list({ search: 'Khuvsgul' })).items;

    await client.destinations.update({
      id: khuvsgul?.id ?? '',
      channelId: other.id,
      imageId: addFile(org).id,
      description: 'Written for the other website.',
    });

    const facets = Facets.parse((await call(key, 'GET', '/tours/facets')).body);

    expect(facets.destinations).toEqual([
      { value: 'Khuvsgul', label: 'Khuvsgul', count: 1, picture: null, description: '' },
    ]);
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
