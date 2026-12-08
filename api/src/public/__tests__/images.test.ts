import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addFile, editProduct, setCoreDown } from '#/test/fake-core.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
import { shop, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();

const Images = z.object({ images: z.array(z.string()) });

const Listed = z.object({ items: z.array(Images) });

const pathsOf = (images: string[]) => images.map((url) => new URL(url).pathname);

const openImage = (path: string) => fetch(`${at.origin}${path}`, { redirect: 'manual' });

describe('tour photos', () => {
  it("shows the tour's product photos, main one first, and serves only a published tour's", async () => {
    const { org, client, tour, key } = await shop();

    const frontId = addFile(org);
    const backId = addFile(org);
    await client.tours.update({ id: tour.id, imageIds: [frontId, backId] });

    const photos = [
      `/public/images/${org}/${tour.id}/${frontId}`,
      `/public/images/${org}/${tour.id}/${backId}`,
    ];

    const listed = Listed.parse((await call(key, 'GET', '/tours')).body);

    expect(listed.items.map((item) => pathsOf(item.images))).toEqual([photos]);
    expect(JSON.stringify(listed)).not.toContain('productId');

    const one = Images.parse((await call(key, 'GET', `/tours/${tour.id}`)).body);

    expect(pathsOf(one.images)).toEqual(photos);

    const front = await openImage(photos[0] ?? '');

    expect(front.status).toBe(302);
    expect(front.headers.get('location')).toBe(`https://files.test/${frontId}`);
    setCoreDown(org, 'products', true);
    expect((await openImage(photos[0] ?? '')).status).toBe(302);
    setCoreDown(org, 'products', false);
    expect((await openImage(`/public/images/${org}/${tour.id}/file-other`)).status).toBe(404);
    expect((await openImage(`/public/images/${newOrg()}/${tour.id}/${frontId}`)).status).toBe(404);

    await client.tours.setStatus({ id: tour.id, status: 'archived' });

    expect((await openImage(photos[1] ?? '')).status).toBe(404);
  });

  it('lists tours with no photos when the product has none or core does not answer', async () => {
    const { org, tour, key } = await shop();

    expect(Images.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);

    if (!tour.productId) throw new Error('the tour has no product');

    editProduct(org, tour.productId, { imageIds: ['file-front'] });
    setCoreDown(org, 'products', true);

    const listed = await call(key, 'GET', '/tours');

    expect(listed.status).toBe(200);
    expect(Listed.parse(listed.body).items).toMatchObject([{ images: [] }]);
  });
});

it('shows only the published cover and day photos, including after a new version replaces them', async () => {
  const { key, org, client, tour } = await shop();
  const viewer = clientAs(org, ['tms.tour.view']);
  const foreign = newOrg();
  const cover = addFile(org);
  const dayPhoto = addFile(org);
  const id = (await client.itineraries.createDraft({ tourId: tour.id })).id;

  const days = (await client.itineraries.get({ id })).days.map(({ dayNumber, title }, i) => ({
    dayNumber,
    title,
    imageIds: i === 0 ? [dayPhoto] : [],
  }));

  const path = (file: string) => `/public/images/${org}/${tour.id}/${file}`;

  await expect(
    viewer.itineraries.saveDays({ id, days, coverImageId: cover }),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(viewer.tours.update({ id: tour.id, imageIds: [cover] })).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(clientAs(foreign).tours.images({ id: tour.id })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await client.itineraries.saveDays({ id, coverImageId: cover, days });

  for (const invalid of [addFile(foreign), addFile(org, 'application/pdf')]) {
    await expect(
      client.itineraries.saveDays({ id, coverImageId: invalid, days: [] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  }

  await expect(viewer.itineraries.get({ id })).resolves.toMatchObject({
    coverImageId: cover,
    days,
  });
  expect((await openImage(path(cover))).status).toBe(404);
  expect((await openImage(path(dayPhoto))).status).toBe(404);

  await client.itineraries.publish({ id });
  const catalog = z.object({ itineraryCoverUrl: z.string(), itinerary: z.array(Images) });
  const detail = catalog.parse((await call(key, 'GET', `/tours/${tour.id}`)).body);
  expect(new URL(detail.itineraryCoverUrl).pathname).toBe(path(cover));
  expect(pathsOf(detail.itinerary[0]?.images ?? [])).toEqual([path(dayPhoto)]);
  expect((await openImage(path(dayPhoto))).headers.get('location')).toBe(
    `https://files.test/${dayPhoto}`,
  );

  const next = await client.itineraries.createDraft({ tourId: tour.id });
  expect(next.coverImageId).toBe(cover);
  expect((await client.itineraries.get({ id: next.id })).days[0]?.imageIds).toEqual([dayPhoto]);
  await client.itineraries.saveDays({
    id: next.id,
    coverImageId: null,
    days: days.map((day) => ({ ...day, imageIds: [] })),
  });
  await client.itineraries.publish({ id: next.id });
  expect((await openImage(path(dayPhoto))).status).toBe(404);
  expect((await openImage(path(cover))).status).toBe(404);
  expect((await viewer.itineraries.get({ id })).coverImageId).toBe(cover);
});
