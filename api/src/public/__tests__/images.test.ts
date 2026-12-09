import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { editProduct, setCoreDown } from '#/test/fake-core.ts';
import { addFile } from '#/test/fake-files.ts';
import { clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';
import { shop, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();

const Picture = z.object({
  url: z.string(),
  role: z.string(),
  alt: z.string(),
  caption: z.string(),
});

const Detail = z.object({ images: z.array(z.string()), pictures: z.array(Picture) });

const Listed = z.object({ items: z.array(z.object({ images: z.array(z.string()) })) });

const pathOf = (url: string) => new URL(url).pathname;

const openImage = (path: string) => fetch(`${at.origin}${path}`, { redirect: 'manual' });

describe('tour pictures on the portal', () => {
  it("shows only the published revision's pictures, cover first, and keeps drafts private", async () => {
    const { org, client, tour, departure, key } = await shop();
    const path = (fileId: string) => `/public/images/${org}/${tour.id}/${fileId}`;
    const [front, side, back] = [addFile(org), addFile(org), addFile(org)];

    await client.media.add({ tourId: tour.id, fileId: front.id, altMn: 'Манхан', altEn: 'Dunes' });
    await client.media.add({
      tourId: tour.id,
      fileId: side.id,
      decorative: true,
      captionEn: 'At dusk',
    });

    // Saved, not published: the public sees no picture, and the address answers nothing.
    expect(Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);
    expect((await openImage(path(front.id))).status).toBe(404);

    await client.tours.publishChanges({ id: tour.id });

    const english = Detail.parse((await call(key, 'GET', `/tours/${tour.id}?language=en`)).body);

    expect(english.images.map(pathOf)).toEqual([path(front.id), path(side.id)]);
    expect(english.pictures).toMatchObject([
      { role: 'cover', alt: 'Dunes', caption: '' },
      { role: 'gallery', alt: '', caption: 'At dusk' },
    ]);
    expect(
      Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).pictures[0],
    ).toMatchObject({ alt: 'Манхан' });
    expect(
      Listed.parse((await call(key, 'GET', '/tours')).body).items.map((item) =>
        item.images.map(pathOf),
      ),
    ).toEqual([[path(front.id), path(side.id)]]);

    // The address redirects to core's short-lived link for the file, and nothing of TMS's own.
    const opened = await openImage(path(front.id));

    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toBe(`https://files.test/${front.id}`);
    expect(opened.headers.get('set-cookie')).toBeNull();
    expect((await openImage(`/public/images/${org}/${tour.id}/${back.id}`)).status).toBe(404);
    expect((await openImage(`/public/images/${newOrg()}/${tour.id}/${front.id}`)).status).toBe(404);

    // A picture taken off and another added wait for the next publish, then the old one goes.
    const shownNow = await client.media.list({ tourId: tour.id });

    await client.media.remove({ id: shownNow[1]?.id ?? '' });
    await client.media.add({ tourId: tour.id, fileId: back.id, altMn: 'Хавцал' });

    expect(
      Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images.map(pathOf),
    ).toEqual([path(front.id), path(side.id)]);
    expect((await openImage(path(back.id))).status).toBe(404);

    await client.tours.publishChanges({ id: tour.id });

    expect(
      Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images.map(pathOf),
    ).toEqual([path(front.id), path(back.id)]);
    expect((await openImage(path(side.id))).status).toBe(404);

    // Off sale, no picture is served (one not opened in the last minute: links are reused).
    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });
    await client.tours.setStatus({ id: tour.id, status: 'archived' });

    expect((await openImage(path(back.id))).status).toBe(404);
  });

  it("never serves a private trip's pictures", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });
    await client.quotations.accept({ id: draft.id });

    const booking = await client.quotations.convert({
      quotationId: draft.id,
      startDate: daysFromNow(40),
      travellers: [{}, { firstName: 'Bold' }, {}],
    });

    const file = addFile(org);

    await client.media.add({ tourId: booking.tourId, fileId: file.id, altMn: 'Хувийн' });
    await expect(client.tours.publishChanges({ id: booking.tourId })).rejects.toMatchObject({
      status: 409,
    });
    expect((await openImage(`/public/images/${org}/${booking.tourId}/${file.id}`)).status).toBe(
      404,
    );
  });

  it('publishes a product gallery only with its tour revision and keeps the old URLs until approval', async () => {
    const { org, client, tour, key } = await shop();

    const [front, back] = [addFile(org), addFile(org)];

    if (!tour.productId) throw new Error('the tour has no product');

    await client.tours.update({ id: tour.id, imageIds: [front.id, back.id] });
    const path = (id: string) => `/public/images/${org}/${tour.id}/${id}`;
    expect(Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);
    expect((await openImage(path(front.id))).status).toBe(404);
    await client.tours.publishChanges({ id: tour.id });

    const photos = [
      `/public/images/${org}/${tour.id}/${front.id}`,
      `/public/images/${org}/${tour.id}/${back.id}`,
    ];

    const one = Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body);

    expect(one.images.map(pathOf)).toEqual(photos);
    expect(one.pictures).toMatchObject([
      { role: 'cover', alt: '' },
      { role: 'gallery', alt: '' },
    ]);
    expect(
      Listed.parse((await call(key, 'GET', '/tours')).body).items.map((item) =>
        item.images.map(pathOf),
      ),
    ).toEqual([photos]);

    const opened = await openImage(photos[0] ?? '');

    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toBe(`https://files.test/${front.id}`);
    expect((await openImage(`/public/images/${org}/${tour.id}/file-other`)).status).toBe(404);

    await client.tours.update({ id: tour.id, imageIds: [] });
    expect((await openImage(path(front.id))).status).toBe(302);
    expect(
      Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images.map(pathOf),
    ).toEqual(photos);
    await client.tours.publishChanges({ id: tour.id });
    expect((await openImage(path(front.id))).status).toBe(404);
    expect(Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);

    // Once the tour publishes pictures of its own, they are what shows and is served.
    const own = addFile(org);

    await client.media.add({ tourId: tour.id, fileId: own.id, altMn: 'Манхан' });
    await client.tours.publishChanges({ id: tour.id });

    expect(
      Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images.map(pathOf),
    ).toEqual([`/public/images/${org}/${tour.id}/${own.id}`]);
    expect((await openImage(photos[1] ?? '')).status).toBe(404);
  });

  it('lists tours with no photos when the product has none or core does not answer', async () => {
    const { org, tour, key } = await shop();

    expect(Detail.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);

    if (!tour.productId) throw new Error('the tour has no product');

    editProduct(org, tour.productId, { imageIds: ['file-front'] });
    setCoreDown(org, 'products', true);

    const listed = await call(key, 'GET', '/tours');

    expect(listed.status).toBe(200);
    expect(Listed.parse(listed.body).items).toMatchObject([{ images: [] }]);
  });

  it("adds the core product's photos to the tour when asked, and never deletes them in core", async () => {
    const { org, client, tour } = await shop();
    const [front, back] = [addFile(org), addFile(org)];

    if (!tour.productId) throw new Error('the tour has no product');

    editProduct(org, tour.productId, { imageIds: [front.id, back.id] });

    const imported = await client.media.importProductPhotos({ tourId: tour.id });

    expect(imported.map((picture) => [picture.fileId, picture.role])).toEqual([
      [front.id, 'cover'],
      [back.id, 'gallery'],
    ]);
    expect(await client.media.importProductPhotos({ tourId: tour.id })).toEqual([]);

    // Taken off the tour, a photo the product still shows is never released for deletion.
    expect(await client.media.remove({ id: imported[1]?.id ?? '' })).toMatchObject({
      fileId: back.id,
      stillUsed: true,
    });

    editProduct(org, tour.productId, { imageIds: [back.id] });

    expect(await client.media.remove({ id: imported[0]?.id ?? '' })).toMatchObject({
      fileId: front.id,
      stillUsed: false,
    });
  });
});

it('shows only the published cover and day photos, including after a new version replaces them', async () => {
  const { key, org, client, tour } = await shop();
  const viewer = clientAs(org, ['tms.tour.view']);
  const foreign = newOrg();
  const cover = addFile(org).id;
  const dayPhoto = addFile(org).id;
  const captionedPhoto = addFile(org).id;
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
  await client.dayMedia.add({
    itineraryId: id,
    dayNumber: 1,
    fileId: captionedPhoto,
    altMn: 'Манхан',
    captionEn: 'Dunes in the morning',
  });
  expect((await openImage(path(captionedPhoto))).status).toBe(404);

  for (const invalid of [
    addFile(foreign).id,
    addFile(org, { contentType: 'application/pdf' }).id,
  ]) {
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
  expect((await openImage(path(cover))).status).toBe(404);
  expect((await openImage(path(dayPhoto))).status).toBe(404);
  expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
    itineraryCoverUrl: null,
  });
  await client.tours.publishChanges({ id: tour.id });

  expect((await openImage(path(captionedPhoto))).status).toBe(302);
  const inEnglish = await call(key, 'GET', `/tours/${tour.id}?language=en`);
  expect(inEnglish.body).toMatchObject({
    dayPictures: [
      {
        dayNumber: 1,
        alt: 'Манхан',
        caption: 'Dunes in the morning',
      },
    ],
  });

  const catalog = z.object({
    itineraryCoverUrl: z.string(),
    itinerary: z.array(z.object({ images: z.array(z.string()) })),
  });

  const detail = catalog.parse((await call(key, 'GET', `/tours/${tour.id}`)).body);
  expect(new URL(detail.itineraryCoverUrl).pathname).toBe(path(cover));
  expect((detail.itinerary[0]?.images ?? []).map(pathOf)).toEqual([path(dayPhoto)]);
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

  const copied = (await client.dayMedia.list({ itineraryId: next.id })).find(
    (picture) => picture.fileId === captionedPhoto,
  );

  expect(copied).toBeDefined();
  await client.dayMedia.remove({ id: copied?.id ?? '' });
  await client.itineraries.publish({ id: next.id });
  expect((await openImage(path(captionedPhoto))).status).toBe(302);
  expect((await openImage(path(cover))).status).toBe(302);
  expect((await openImage(path(dayPhoto))).status).toBe(302);
  expect(catalog.parse((await call(key, 'GET', `/tours/${tour.id}`)).body)).toEqual(detail);
  await client.tours.publishChanges({ id: tour.id });
  expect((await openImage(path(dayPhoto))).status).toBe(404);
  expect((await openImage(path(cover))).status).toBe(404);
  expect((await openImage(path(captionedPhoto))).status).toBe(404);
  expect((await viewer.itineraries.get({ id })).coverImageId).toBe(cover);
});
