import { expect, it } from 'vite-plus/test';
import { serveApi } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

serveApi();

const plan = {
  name: 'Lake circuit',
  durationDays: 2,
  contentLanguage: 'en' as const,
  notes: 'Bring boots',
  days: [
    { dayNumber: 1, title: 'Meet', meetingTime: '08:00' },
    { dayNumber: 1, title: 'Ride', transport: 'Horse' },
    { dayNumber: 2, title: 'Lake', meals: ['Lunch'] },
  ],
};

it('copies the ordered days once and keeps the new itinerary independent', async () => {
  const client = clientAs(newOrg());
  const template = await client.itineraryTemplates.save(plan);

  const input = {
    name: 'North',
    durationDays: 2,
    currency: 'MNT',
    itineraryTemplateId: template.id,
  };

  await expect(client.tours.create({ ...input, durationDays: 1 })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  const tour = await client.tours.create(input);
  expect(tour.contentLanguage).toBe('en');
  const [version] = await client.itineraries.list({ tourId: tour.id });
  await client.itineraryTemplates.save({
    ...plan,
    id: template.id,
    days: [
      { dayNumber: 1, title: 'New start' },
      { dayNumber: 2, title: 'Lake' },
    ],
  });
  await client.itineraryTemplates.remove({ id: template.id });
  expect(await client.itineraries.get({ id: version?.id ?? '' })).toMatchObject({
    notes: plan.notes,
    days: plan.days,
  });
  await expect(client.tours.create(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('checks channel visibility, permissions, organisation and complete plans', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const web = await client.channels.create({ name: 'Web', kind: 'website' });
  const office = await client.channels.create({ name: 'Office', kind: 'direct' });
  const saved = await client.itineraryTemplates.save({ ...plan, channelId: web.id });
  expect((await client.itineraryTemplates.list({ channelId: web.id })).items).toMatchObject([
    { id: saved.id },
  ]);
  expect((await client.itineraryTemplates.list({ channelId: office.id })).items).toEqual([]);
  await expect(clientAs(newOrg()).itineraryTemplates.get({ id: saved.id })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(
    clientAs(org, ['tms.tour.view']).itineraryTemplates.save(plan),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(client.itineraryTemplates.save({ ...plan, durationDays: 3 })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
});

it('keeps shared photos and restores suppliers when editing a template', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const supplier = await client.suppliers.create({ name: 'Lake camp' });
  const coverImageId = addFile(org).id;

  const photo = {
    dayNumber: 1,
    fileId: addFile(org).id,
    altMn: 'Нуур',
    altEn: 'Lake',
    captionMn: '',
    captionEn: '',
    decorative: false,
  };

  const input = {
    ...plan,
    coverImageId,
    pictures: [photo],
    days: [{ dayNumber: 1, title: 'At camp', supplierId: supplier.id }, ...plan.days],
  };

  await expect(
    client.itineraryTemplates.save({ ...input, pictures: [photo, photo] }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    client.itineraryTemplates.save({ ...input, coverImageId: addFile(newOrg()).id }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  const saved = await client.itineraryTemplates.save(input);
  const template = await client.itineraryTemplates.get({ id: saved.id });
  expect(template.days[0]?.supplierName).toBe(supplier.name);

  const tour = await client.tours.create({
    name: 'Lake',
    currency: 'MNT',
    durationDays: 2,
    itineraryTemplateId: saved.id,
  });

  const [version] = await client.itineraries.list({ tourId: tour.id });
  const copy = await client.itineraries.get({ id: version?.id ?? '' });
  expect(copy).toMatchObject({ coverImageId, pictures: [photo] });
  expect(copy.days[0]?.supplierName).toBe(supplier.name);
  expect(await client.dayMedia.remove({ id: copy.pictures[0]?.id ?? '' })).toMatchObject({
    stillUsed: true,
  });
  expect((await client.itineraryTemplates.get({ id: saved.id })).pictures).toMatchObject([photo]);
});
