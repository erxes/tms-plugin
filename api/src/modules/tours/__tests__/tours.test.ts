import { describe, expect, it } from 'vite-plus/test';
import { addFile } from '#/test/fake-files.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const draftTour = { name: 'Lake Khuvsgul', durationDays: 2, currency: 'MNT' };

describe('tours', () => {
  it('makes a code from the name and length when none is given, unique in the organisation', async () => {
    const client = clientAs(newOrg());

    const first = await client.tours.create(draftTour);
    const second = await client.tours.create(draftTour);

    expect([first.code, second.code]).toEqual(['LAKE2', 'LAKE2-2']);
    await expect(client.tours.update({ id: first.id, code: 'KHUV2' })).resolves.toMatchObject({
      code: 'KHUV2',
    });
  });

  it('refuses a smallest group larger than the largest, on create and on edit', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.tours.create({ ...draftTour, code: 'K1', minGroupSize: 8, maxGroupSize: 3 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const tour = await client.tours.create({
      ...draftTour,
      code: 'K2',
      minGroupSize: 2,
      maxGroupSize: 6,
    });

    await expect(client.tours.update({ id: tour.id, minGroupSize: 8 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(client.tours.update({ id: tour.id, maxGroupSize: 1 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({
      minGroupSize: 2,
      maxGroupSize: 6,
    });
    await expect(
      client.tours.update({ id: tour.id, minGroupSize: 6, maxGroupSize: 6 }),
    ).resolves.toMatchObject({ minGroupSize: 6, maxGroupSize: 6 });
    await expect(
      client.tours.update({ id: tour.id, minGroupSize: 40, maxGroupSize: null }),
    ).resolves.toMatchObject({ minGroupSize: 40, maxGroupSize: null });
  });

  it('duplicates a tour with its latest itinerary as a draft, days included', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const cover = addFile(org).id;
    const gallery = [addFile(org).id, addFile(org).id];
    const tour = await client.tours.create({ ...draftTour, code: 'K3', imageIds: gallery });
    const v1 = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({
      id: v1.id,
      coverImageId: cover,
      days: [
        { dayNumber: 1, title: 'Fly to Murun' },
        { dayNumber: 2, title: 'Drive to the lake' },
      ],
    });
    await client.itineraries.publish({ id: v1.id });

    const v2 = await client.itineraries.createDraft({ tourId: tour.id, notes: 'Summer' });

    await client.itineraries.saveDays({
      id: v2.id,
      days: [
        {
          dayNumber: 1,
          title: 'Fly to Murun',
          meals: ['Lunch'],
          activities: ['Market walk'],
          imageIds: gallery,
          accommodation: 'Hotel',
        },
        { dayNumber: 2, title: 'Ride to the lake', transport: 'Horse' },
      ],
    });

    const copy = await client.tours.duplicate({ id: tour.id, code: 'K3-COPY', name: 'Copy' });
    const versions = await client.itineraries.list({ tourId: copy.id });

    await expect(client.tours.images({ id: copy.id })).resolves.toEqual(gallery);
    expect(versions).toMatchObject([
      {
        version: 1,
        status: 'draft',
        notes: 'Summer',
        coverImageId: cover,
        dayCount: 2,
        publishedAt: null,
      },
    ]);
    await expect(client.itineraries.get({ id: versions[0]?.id ?? '' })).resolves.toMatchObject({
      days: [
        {
          dayNumber: 1,
          title: 'Fly to Murun',
          meals: ['Lunch'],
          activities: ['Market walk'],
          imageIds: gallery,
          accommodation: 'Hotel',
        },
        { dayNumber: 2, title: 'Ride to the lake', transport: 'Horse' },
      ],
    });
    await expect(client.itineraries.list({ tourId: tour.id })).resolves.toHaveLength(2);
    await expect(
      client.tours.duplicate({ id: tour.id, name: 'Lake again' }),
    ).resolves.toMatchObject({
      code: 'LAKE2',
    });
  });
});
