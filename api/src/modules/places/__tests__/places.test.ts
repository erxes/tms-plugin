import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { auditOf, type Client, clientAs, newOrg, where } from '#/test/helpers.ts';

serveApi();

const newTour = (client: Client, fields: Record<string, unknown> = {}) =>
  client.tours.create({ name: 'Gobi in three days', durationDays: 3, currency: 'MNT', ...fields });

describe('destinations', () => {
  it('keeps destinations with a picture and words, newest first, found by name', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const picture = addFile(org);

    const gobi = await client.destinations.create({
      name: 'Gobi',
      description: 'Dunes and canyons.',
      imageId: picture.id,
    });

    const altai = await client.destinations.create({ name: 'Altai' });

    expect(gobi).toMatchObject({
      imageId: picture.id,
      active: true,
      tours: 0,
      createdBy: `user-${org}`,
    });
    expect((await client.destinations.list({})).items.map((row) => row.name)).toEqual([
      'Altai',
      'Gobi',
    ]);
    expect((await client.destinations.list({ search: 'dunes' })).items).toEqual([gobi]);

    await client.destinations.update({ id: altai.id, active: false });

    expect(
      (await client.destinations.list({ filter: where('subject.active', true) })).items,
    ).toEqual([gobi]);
    await expect(client.destinations.create({ name: 'gobi' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another destination has this name',
    });
    await expect(
      client.destinations.update({ id: altai.id, imageId: 'not-a-file' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(await client.destinations.remove({ id: altai.id })).toEqual({ id: altai.id });
    await expect(client.destinations.get({ id: altai.id })).rejects.toThrow('No such destination');
    expect((await auditOf(org)).map((entry) => entry.action)).toEqual([
      'tms.destination.created',
      'tms.destination.created',
      'tms.destination.updated',
      'tms.destination.deleted',
    ]);
  });

  it('counts the tours that go there, and adds names a tour is saved with', async () => {
    const client = clientAs(newOrg());
    const gobi = await client.destinations.create({ name: 'Gobi' });
    const tour = await newTour(client, { destinations: ['gobi', 'Dalanzadgad'] });

    await newTour(client, { destinations: ['Gobi'] });

    expect(await client.destinations.get({ id: gobi.id })).toMatchObject({ tours: 2 });
    expect(
      (await client.destinations.list({ sort: { by: 'tours', direction: 'desc' } })).items,
    ).toMatchObject([
      { name: 'Gobi', tours: 2 },
      { name: 'Dalanzadgad', tours: 1 },
    ]);

    await client.tours.update({ id: tour.id, destination: 'Khuvsgul, Murun' });

    expect((await client.destinations.list({ search: 'u' })).items.map((row) => row.name)).toEqual(
      expect.arrayContaining(['Khuvsgul', 'Murun']),
    );
  });

  it('renames the place in every tour that goes there, keeping their order', async () => {
    const client = clientAs(newOrg());
    const tour = await newTour(client, { destinations: ['Dalanzadgad', 'gobi', 'Khongor'] });
    const [gobi] = (await client.destinations.list({ search: 'Gobi' })).items;

    await client.destinations.update({ id: gobi?.id ?? '', name: 'Gobi Desert' });

    expect(await client.tours.get({ id: tour.id })).toMatchObject({
      destinations: ['Dalanzadgad', 'Gobi Desert', 'Khongor'],
      destination: 'Dalanzadgad, Gobi Desert, Khongor',
    });
  });

  it('refuses to delete a destination a tour uses', async () => {
    const client = clientAs(newOrg());

    await newTour(client, { destinations: ['Gobi'] });

    const [gobi] = (await client.destinations.list({})).items;

    await expect(client.destinations.remove({ id: gobi?.id ?? '' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Tours using Gobi: 1. Take it off them, or switch it off instead',
    });
  });

  it('shows another organisation nothing, and needs tour manage to change it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const gobi = await client.destinations.create({ name: 'Gobi' });
    const stranger = clientAs(newOrg());

    expect((await stranger.destinations.list({})).items).toEqual([]);
    await expect(stranger.destinations.get({ id: gobi.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const viewer = clientAs(org, [PERMISSIONS.view]);

    expect((await viewer.destinations.list({})).items).toHaveLength(1);
    await expect(viewer.destinations.create({ name: 'Altai' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.destinations.update({ id: gobi.id, name: 'X' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.destinations.remove({ id: gobi.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('tour categories', () => {
  it('keeps categories, counts their tours, renames them in tours and refuses to delete a used one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const nature = await client.tourCategories.create({ name: 'Nature', description: 'Outdoors.' });
    const tour = await newTour(client, { category: 'nature' });

    await newTour(client, { category: 'Culture' });

    expect((await client.tourCategories.list({})).items).toMatchObject([
      { name: 'Culture', tours: 1 },
      { name: 'Nature', tours: 1, description: 'Outdoors.' },
    ]);
    await expect(client.tourCategories.create({ name: 'CULTURE' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Another tour category has this name',
    });

    await client.tourCategories.update({ id: nature.id, name: 'Wild nature' });

    expect(await client.tours.get({ id: tour.id })).toMatchObject({ category: 'Wild nature' });
    await expect(client.tourCategories.remove({ id: nature.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    await client.tours.update({ id: tour.id, category: '' });

    expect(await client.tourCategories.remove({ id: nature.id })).toEqual({ id: nature.id });
    expect((await auditOf(org)).map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['tms.tour_category.updated', 'tms.tour_category.deleted']),
    );
  });

  it('shows another organisation nothing, and needs tour manage to change it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const nature = await client.tourCategories.create({ name: 'Nature' });

    expect((await clientAs(newOrg()).tourCategories.list({})).items).toEqual([]);

    const viewer = clientAs(org, [PERMISSIONS.view]);

    expect(await viewer.tourCategories.get({ id: nature.id })).toMatchObject({ name: 'Nature' });
    await expect(viewer.tourCategories.create({ name: 'Culture' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.tourCategories.remove({ id: nature.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
