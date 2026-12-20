import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';

serveApi();

const photo = (dayNumber: number, fileId: string, id?: string) => ({
  id,
  dayNumber,
  fileId,
  altMn: 'Гэр',
  altEn: 'Camp',
  captionMn: 'Зургийн эх сурвалж',
  captionEn: 'Photo by the fixture author, cropped',
  decorative: false,
});

const withDraft = async (client: Client) => {
  const tour = await client.tours.create({ name: 'Day plans', durationDays: 2, currency: 'MNT' });
  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  return client.itineraries.saveDays({
    id: draft.id,
    days: [
      { dayNumber: 1, title: 'First', meals: ['breakfast'] },
      {
        dayNumber: 2,
        title: 'Second',
        activities: ['Hike'],
        translations: { en: { title: 'Camp' } },
      },
    ],
  });
};

it('saves reordered entries, copied text and one ordered gallery in the same version', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const draft = await withDraft(client);
  const firstFile = addFile(org).id;
  const secondFile = addFile(org).id;

  const [legacy, source, extra] = [
    addFile(org).id,
    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 1, fileId: firstFile }),
    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 2, fileId: secondFile }),
  ];

  const [first, second] = draft.days;

  if (!first || !second) throw new Error('Missing fixture entries');

  await client.itineraries.saveDays({
    id: draft.id,
    days: [first, { ...second, imageIds: [legacy] }],
  });

  const review = await client.itineraries.get({ id: draft.id });

  const save = {
    id: draft.id,
    daysToken: review.daysToken,
    days: [
      { ...second, dayNumber: 1, imageIds: [] },
      { ...first, dayNumber: 2 },
      { ...second, id: undefined, copiedFromId: second.id, dayNumber: 3, imageIds: [] },
    ],
    gallery: {
      reviewToken: review.reviewToken,
      pictures: [
        photo(1, legacy),
        photo(1, secondFile, extra.id),
        photo(2, firstFile, source.id),
        photo(3, secondFile),
      ],
    },
  };

  const saved = await client.itineraries.saveDays(save);

  expect(saved.days).toMatchObject([
    { id: second.id, dayNumber: 1, imageIds: [], title: 'Second', activities: ['Hike'] },
    { id: first.id, dayNumber: 2, title: 'First', meals: ['breakfast'] },
    {
      dayNumber: 3,
      title: 'Second',
      activities: ['Hike'],
      translations: { en: { title: 'Camp' } },
    },
  ]);
  expect(saved.days[2]?.id).not.toBe(second.id);
  expect(saved.pictures).toMatchObject([
    { dayNumber: 1, fileId: legacy, position: 0 },
    { id: extra.id, dayNumber: 1, fileId: secondFile, position: 1 },
    { id: source.id, dayNumber: 2, fileId: firstFile, position: 0 },
    {
      dayNumber: 3,
      fileId: secondFile,
      position: 0,
      captionEn: 'Photo by the fixture author, cropped',
    },
  ]);
  expect(saved.pictures[3]?.id).not.toBe(extra.id);
  expect(saved.released).toEqual([]);
  await expect(client.itineraries.saveDays(save)).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(client.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    days: saved.days,
    pictures: saved.pictures,
  });
});

it('rejects duplicate attachments, unrelated file ownership, unauthorized and stale gallery saves', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const draft = await withDraft(client);
  const outsider = newOrg();
  const fileId = addFile(org).id;

  const request = {
    id: draft.id,
    days: draft.days,
    daysToken: draft.daysToken,
    gallery: { reviewToken: draft.reviewToken, pictures: [photo(1, fileId)] },
  };

  await expect(
    clientAs(org, [PERMISSIONS.view]).itineraries.saveDays(request),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(clientAs(outsider).itineraries.saveDays(request)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(
    client.itineraries.saveDays({
      ...request,
      gallery: { ...request.gallery, pictures: [photo(1, addFile(outsider).id)] },
    }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    client.itineraries.saveDays({
      ...request,
      gallery: { ...request.gallery, pictures: [photo(1, fileId), photo(1, fileId)] },
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(client.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    pictures: [],
    days: draft.days,
  });

  const results = await Promise.allSettled([
    client.itineraries.saveDays(request),
    client.itineraries.saveDays(request),
  ]);

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((result) => result.status === 'rejected')).toMatchObject([
    { reason: { code: 'CONFLICT' } },
  ]);

  const saved = await client.itineraries.get({ id: draft.id });

  expect(saved.pictures).toHaveLength(1);
  await expect(
    client.itineraries.publish({ id: draft.id, reviewToken: draft.reviewToken }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await client.itineraries.publish({ id: draft.id, reviewToken: saved.reviewToken });
  await expect(
    client.itineraries.saveDays({
      ...request,
      daysToken: saved.daysToken,
      gallery: { ...request.gallery, reviewToken: saved.reviewToken },
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(client.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    status: 'published',
    pictures: saved.pictures,
    days: saved.days,
  });
});

it('saves an itinerary with a day still unwritten, its pictures on the written days only', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const draft = await withDraft(client);
  const fileId = addFile(org).id;
  const [, second] = draft.days;

  if (!second) throw new Error('Missing fixture entries');

  // Day 1 is taken out and left for later: day 2 and its picture are saved all the same.
  const saved = await client.itineraries.saveDays({
    id: draft.id,
    days: [second],
    daysToken: draft.daysToken,
    gallery: { reviewToken: draft.reviewToken, pictures: [photo(2, fileId)] },
  });

  expect(saved.days.map((day) => day.dayNumber)).toEqual([2]);
  expect(saved.pictures).toMatchObject([{ dayNumber: 2, fileId }]);

  // A picture has no place on the day nothing is written for, and the itinerary can't go out.
  await expect(
    client.itineraries.saveDays({
      id: draft.id,
      days: saved.days,
      daysToken: saved.daysToken,
      gallery: { reviewToken: saved.reviewToken, pictures: [photo(1, fileId)] },
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(client.itineraries.publish({ id: draft.id })).rejects.toMatchObject({
    code: 'CONFLICT',
    data: { missing: [1] },
  });

  // With no day written at all, the save still stands.
  const emptied = await client.itineraries.saveDays({
    id: draft.id,
    days: [],
    daysToken: saved.daysToken,
    gallery: { reviewToken: saved.reviewToken, pictures: [] },
  });

  expect(emptied).toMatchObject({ days: [], pictures: [] });
});
