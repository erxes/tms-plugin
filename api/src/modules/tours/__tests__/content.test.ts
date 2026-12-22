import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addFile, denyFiles } from '#/test/fake-files.ts';
import { ALL, type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const newTour = (client: Client, fields: Record<string, unknown> = {}) =>
  client.tours.create({ name: 'Gobi in three days', durationDays: 3, currency: 'MNT', ...fields });

describe('tour content', () => {
  it('keeps structured words and places, and the joined place for older readers', async () => {
    const client = clientAs(newOrg());

    const tour = await newTour(client, {
      summary: 'Dunes, canyons and a night in a ger.',
      highlights: ['Khongor dunes', 'Yolyn Am'],
      importantInfo: 'Bring a warm jacket.',
      terms: 'Prices are per person.',
      seoTitle: 'Gobi tour',
      seoDescription: 'Three days in the Gobi.',
      destinations: ['Gobi', 'Dalanzadgad'],
    });

    expect(tour).toMatchObject({
      contentLanguage: 'mn',
      destinations: ['Gobi', 'Dalanzadgad'],
      destination: 'Gobi, Dalanzadgad',
      highlights: ['Khongor dunes', 'Yolyn Am'],
    });

    // A client that still sends the joined text gets the list made from it.
    await expect(
      client.tours.update({ id: tour.id, destination: 'Khuvsgul, Murun' }),
    ).resolves.toMatchObject({
      destinations: ['Khuvsgul', 'Murun'],
      destination: 'Khuvsgul, Murun',
    });
    await expect(
      client.tours.update({ id: tour.id, destinations: ['Gobi', 'gobi'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    expect((await client.destinations.list({})).items.map((place) => place.name)).toEqual(
      expect.arrayContaining(['Gobi', 'Dalanzadgad', 'Khuvsgul', 'Murun']),
    );
  });

  it('starts new tours in the organisation language', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ contentLanguage: 'en' });
    await expect(newTour(client)).resolves.toMatchObject({ contentLanguage: 'en' });
  });

  it('translates field by field, and says what falls back to the tour language', async () => {
    const client = clientAs(newOrg());

    const tour = await newTour(client, {
      name: 'Говийн аялал',
      difficulty: 'Хялбар',
      summary: 'Элс, хавцал',
    });

    const saved = await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      name: 'Gobi tour',
      difficulty: 'Easy',
      summary: '',
    });

    expect(saved).toMatchObject({ name: 'Gobi tour', difficulty: 'Easy', summary: null });
    expect(saved.missing).toEqual(expect.arrayContaining(['summary', 'description']));
    expect(saved.missing).not.toContain('name');

    const english = await client.tours.preview({ id: tour.id, language: 'en' });

    expect(english).toMatchObject({
      version: null,
      language: 'en',
      contentLanguage: 'mn',
      words: { name: 'Gobi tour', difficulty: 'Easy', summary: 'Элс, хавцал' },
    });
    expect(english.fallback).toContain('summary');

    // A later save keeps what it leaves out.
    await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      summary: 'Sand, canyons',
    });
    await expect(client.tours.preview({ id: tour.id, language: 'en' })).resolves.toMatchObject({
      words: { name: 'Gobi tour', difficulty: 'Easy', summary: 'Sand, canyons' },
    });

    await client.tourContent.saveTranslation({ tourId: tour.id, language: 'en', difficulty: null });
    const cleared = await client.tours.preview({ id: tour.id, language: 'en' });
    expect(cleared.words).toMatchObject({
      name: 'Gobi tour',
      difficulty: 'Хялбар',
      summary: 'Sand, canyons',
    });
    expect(cleared.fallback).toContain('difficulty');

    // The tour's own text is never a translation, and never silently replaced.
    await expect(
      client.tourContent.saveTranslation({ tourId: tour.id, language: 'mn', name: 'Gobi' }),
    ).rejects.toThrow('The tour is written in Mongolian: change its own text instead');
    await expect(client.tours.update({ id: tour.id, contentLanguage: 'en' })).rejects.toThrow(
      'remove it before writing the tour in',
    );

    await client.tourContent.removeTranslation({ tourId: tour.id, language: 'en' });
    await expect(
      client.tours.update({ id: tour.id, contentLanguage: 'en' }),
    ).resolves.toMatchObject({
      contentLanguage: 'en',
      name: 'Говийн аялал',
    });
  });

  it('lets only members who change tours translate them', async () => {
    const org = newOrg();
    const tour = await newTour(clientAs(org));
    const viewer = clientAs(org, [PERMISSIONS.view]);

    await expect(viewer.tourContent.listTranslations({ tourId: tour.id })).resolves.toEqual([]);
    await expect(
      viewer.tourContent.saveTranslation({ tourId: tour.id, language: 'en', name: 'Gobi' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('tour pictures', () => {
  it('adds pictures from core, the first as the cover, then orders, words and swaps them', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await newTour(client);

    const [one, two, three] = [
      addFile(org),
      addFile(org, { name: 'dunes.png', contentType: 'image/png' }),
      addFile(org),
    ];

    const cover = await client.media.add({
      tourId: tour.id,
      fileId: one.id,
      altMn: 'Тэмээ',
      altEn: 'Camels',
    });

    const dunes = await client.media.add({ tourId: tour.id, fileId: two.id });
    const third = await client.media.add({ tourId: tour.id, fileId: three.id });

    expect(cover).toMatchObject({
      role: 'cover',
      altMn: 'Тэмээ',
      altEn: 'Camels',
      url: `/core/v1/files/${one.id}/download`,
    });
    expect(dunes).toMatchObject({ role: 'gallery', name: 'dunes.png', contentType: 'image/png' });

    await client.media.reorder({ tourId: tour.id, ids: [cover.id, third.id, dunes.id] });
    await client.media.update({ id: dunes.id, altMn: 'Хонгор элс', captionEn: 'At sunset' });

    const covered = await client.media.setCover({ id: dunes.id });

    expect(covered.map((row) => [row.id, row.role])).toEqual([
      [dunes.id, 'cover'],
      [cover.id, 'gallery'],
      [third.id, 'gallery'],
    ]);
    expect(covered[0]).toMatchObject({ altMn: 'Хонгор элс', altEn: '', captionEn: 'At sunset' });

    // A new file takes the picture's place: its role, order and words stay.
    const four = addFile(org, { name: 'night.jpg' });
    const swapped = await client.media.replace({ id: dunes.id, fileId: four.id });

    expect(swapped.picture).toMatchObject({
      role: 'cover',
      altMn: 'Хонгор элс',
      name: 'night.jpg',
    });
    expect(swapped.released).toEqual({ id: dunes.id, fileId: two.id, stillUsed: false });

    await expect(client.media.remove({ id: third.id })).resolves.toEqual({
      id: third.id,
      fileId: three.id,
      stillUsed: false,
    });
    expect((await client.media.list({ tourId: tour.id })).map((row) => row.id)).toEqual([
      dunes.id,
      cover.id,
    ]);
  });

  it('makes exactly one cover when pictures arrive at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await newTour(client);
    const files = [addFile(org), addFile(org), addFile(org), addFile(org)];

    await Promise.all(files.map((file) => client.media.add({ tourId: tour.id, fileId: file.id })));

    const added = await client.media.list({ tourId: tour.id });

    expect(added).toHaveLength(4);
    expect(added.filter((row) => row.role === 'cover')).toHaveLength(1);
  });

  it('refuses what is not a finished picture of this organisation', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await newTour(client);
    const elsewhere = addFile(newOrg());

    await expect(
      client.media.add({
        tourId: tour.id,
        fileId: addFile(org, { contentType: 'application/pdf', name: 'terms.pdf' }).id,
      }),
    ).rejects.toThrow('Only pictures go on a tour');
    await expect(
      client.media.add({ tourId: tour.id, fileId: addFile(org, { status: 'pending' }).id }),
    ).rejects.toThrow('The file is still uploading');
    await expect(client.media.add({ tourId: tour.id, fileId: elsewhere.id })).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );

    const picture = addFile(org);

    await client.media.add({ tourId: tour.id, fileId: picture.id });
    await expect(client.media.add({ tourId: tour.id, fileId: picture.id })).rejects.toThrow(
      'This picture is here already',
    );
  });

  it('says plainly when core has not given Tours access to files yet', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await newTour(client);
    const picture = addFile(org);

    denyFiles(org);

    const refused = client.media.add({ tourId: tour.id, fileId: picture.id });

    await expect(refused).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(refused).rejects.toThrow('an owner approves its new access in Settings › Plugins');
  });

  it('copies translations and pictures to a duplicate, keeping shared files', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client);
    const picture = addFile(org);
    const media = await client.media.add({ tourId: tour.id, fileId: picture.id });

    await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      name: 'Gobi in three days',
    });

    const copy = await client.tours.duplicate({ id: tour.id, name: 'Gobi copy' });

    await expect(client.tourContent.listTranslations({ tourId: copy.id })).resolves.toMatchObject([
      { language: 'en', name: 'Gobi in three days' },
    ]);

    const [copied] = await client.media.list({ tourId: copy.id });

    expect(copied).toMatchObject({ fileId: picture.id, role: 'cover' });
    await expect(client.media.remove({ id: media.id })).resolves.toMatchObject({ stillUsed: true });
  });

  it('lets only members who change tours change pictures', async () => {
    const org = newOrg();
    const tour = await newTour(clientAs(org));

    const viewer = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.tourManage),
    );

    await expect(viewer.media.list({ tourId: tour.id })).resolves.toEqual([]);
    await expect(
      viewer.media.add({ tourId: tour.id, fileId: addFile(org).id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
