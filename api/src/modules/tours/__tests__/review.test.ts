import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { auditOf, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const day = (title: string) => ({ dayNumber: 1, title });

it('keeps an independent gallery edit and rejects the second stale save of the same days', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const other = clientAs(org, undefined, 'other-staff');
  const tour = await client.tours.create({ name: 'Altai', durationDays: 1, currency: 'MNT' });
  const draft = await client.itineraries.createDraft({ tourId: tour.id });
  const base = await client.itineraries.get({ id: draft.id });

  await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 1, fileId: addFile(org).id });

  const saved = await client.itineraries.saveDays({
    id: draft.id,
    daysToken: base.daysToken,
    days: [day('First staff edit')],
  });

  await expect(
    other.itineraries.saveDays({
      id: draft.id,
      daysToken: base.daysToken,
      days: [day('Stale edit')],
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(client.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    days: [{ title: 'First staff edit' }],
    daysToken: saved.daysToken,
    pictureCount: 1,
  });
});

it('rejects stale gallery and day reviews and publishes the reviewed itinerary once', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const tour = await client.tours.create({ name: 'Terelj', durationDays: 1, currency: 'MNT' });
  const draft = await client.itineraries.createDraft({ tourId: tour.id });
  const saved = await client.itineraries.saveDays({ id: draft.id, days: [day('Morning hike')] });

  const first = await client.dayMedia.add({
    itineraryId: draft.id,
    dayNumber: 1,
    fileId: addFile(org).id,
    altMn: 'Уул',
  });

  await expect(
    client.itineraries.publish({ id: draft.id, reviewToken: saved.reviewToken }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });

  const reviewed = await client.itineraries.get({ id: draft.id });

  const next = await client.itineraries.saveDays({
    id: draft.id,
    daysToken: reviewed.daysToken,
    days: [day('Afternoon hike')],
  });

  await expect(
    client.itineraries.publish({ id: draft.id, reviewToken: reviewed.reviewToken }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });

  const input = { id: draft.id, reviewToken: next.reviewToken };

  await expect(
    clientAs(org, [PERMISSIONS.view, PERMISSIONS.tourManage]).itineraries.publish(input),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(clientAs(newOrg()).itineraries.publish(input)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });

  const [one, two] = await Promise.all([
    client.itineraries.publish(input),
    client.itineraries.publish(input),
  ]);

  expect(one).toEqual(two);
  expect(one.status).toBe('published');
  await expect(client.itineraries.publish(input)).resolves.toEqual(one);
  await expect(client.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    days: [{ title: 'Afternoon hike' }],
  });
  await expect(client.dayMedia.list({ itineraryId: draft.id })).resolves.toMatchObject([
    { id: first.id },
  ]);
  await expect(
    client.itineraries.saveDays({
      id: draft.id,
      daysToken: next.daysToken,
      days: [day('Cannot edit')],
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
});

it('binds tour publication to preview content and acknowledges concurrent and repeated requests once', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour } = await openDeparture(client);

  const getReview = async () => {
    const { review } = await client.tours.preview({ id: tour.id, language: 'en' });

    if (!review) throw new Error('Missing draft review');

    return { id: tour.id, reviewToken: review.token };
  };

  const old = await getReview();

  await client.tours.update({ id: tour.id, summary: 'Edited after the preview' });
  await expect(client.tours.publishChanges(old)).rejects.toMatchObject({ code: 'CONFLICT' });

  const current = await getReview();

  await expect(
    clientAs(org, [PERMISSIONS.view, PERMISSIONS.tourManage]).tours.publishChanges(current),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(clientAs(newOrg()).tours.publishChanges(current)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });

  const [first, repeated] = await Promise.all([
    client.tours.publishChanges(current),
    client.tours.publishChanges(current),
  ]);

  expect(first).toEqual(repeated);
  await expect(client.tours.publishChanges(current)).resolves.toEqual(first);
  await expect(client.tours.revisions({ id: tour.id })).resolves.toMatchObject([
    { version: 2 },
    { version: 1 },
  ]);
  expect((await auditOf(org)).filter((row) => row.action === 'tms.tour.published')).toHaveLength(2);
});

it('uses the same reviewed revision for concurrent first publication and a retry', async () => {
  const org = newOrg();
  const client = clientAs(org);

  const tour = await client.tours.create({
    name: 'First publication',
    description: 'One day in Terelj',
    durationDays: 1,
    market: 'domestic',
    scheduling: 'on_request',
    pricingMode: 'on_request',
    currency: 'MNT',
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });
  const saved = await client.itineraries.saveDays({ id: draft.id, days: [day('Terelj')] });

  await client.itineraries.publish({ id: draft.id, reviewToken: saved.reviewToken });

  const { review } = await client.tours.preview({ id: tour.id, language: 'en' });

  if (!review) throw new Error('Missing draft review');

  const input = { id: tour.id, status: 'published' as const, reviewToken: review.token };

  const [first, repeated] = await Promise.all([
    client.tours.setStatus(input),
    client.tours.setStatus(input),
  ]);

  expect(first).toEqual(repeated);
  expect(first.status).toBe('published');
  await expect(client.tours.setStatus(input)).resolves.toEqual(first);
  await expect(client.tours.revisions({ id: tour.id })).resolves.toMatchObject([{ version: 1 }]);
  expect((await auditOf(org)).filter((row) => row.action === 'tms.tour.published')).toHaveLength(1);
});
