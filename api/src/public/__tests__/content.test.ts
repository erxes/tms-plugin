import { describe, expect, it } from 'vite-plus/test';
import { addFile } from '#/test/fake-files.ts';
import { shop, usePortalApi } from './portal.ts';

const { call, book } = usePortalApi();

describe('public tour content', () => {
  it('serves the published words, or a language asked for with what fell back', async () => {
    const { org, client, tour, key } = await shop(10);

    await client.tours.update({
      id: tour.id,
      difficulty: 'Хялбар',
      summary: 'Элс, хавцал',
      highlights: ['Хонгор элс'],
    });
    await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      name: 'Three days in the Gobi',
      difficulty: 'Easy',
    });
    await client.media.add({ tourId: tour.id, fileId: addFile(org).id, altMn: 'Манхан' });

    // Saved changes wait: the public reads what was published until they are.
    expect((await call(key, 'GET', `/tours/${tour.id}?language=en`)).body).toMatchObject({
      name: tour.name,
      difficulty: '',
      summary: '',
      highlights: [],
    });

    await client.tours.publishChanges({ id: tour.id });

    const own = await call(key, 'GET', `/tours/${tour.id}`);

    expect(own.body).toMatchObject({
      name: tour.name,
      language: 'mn',
      difficulty: 'Хялбар',
      fallback: [],
      summary: 'Элс, хавцал',
      highlights: ['Хонгор элс'],
    });

    const english = await call(key, 'GET', `/tours/${tour.id}?language=en`);

    expect(english.body).toMatchObject({
      name: 'Three days in the Gobi',
      difficulty: 'Easy',
      language: 'en',
      summary: 'Элс, хавцал',
    });
    expect(english.body.fallback).toEqual(expect.arrayContaining(['summary', 'highlights']));
    expect(english.body.fallback).not.toContain('name');
    expect(english.body.fallback).not.toContain('difficulty');

    const listed = await call(key, 'GET', '/tours?language=en');

    expect(listed.body).toMatchObject({
      items: [{ id: tour.id, name: 'Three days in the Gobi', difficulty: 'Easy' }],
    });

    // The published picture, by its public address: never the members' core file address.
    expect(JSON.stringify([own.body, english.body, listed.body])).not.toContain('/core/v1/files');
    expect(JSON.stringify(own.body.images)).toContain(`/public/images/${org}/${tour.id}/`);
    expect((await call(key, 'GET', `/tours/${tour.id}?language=fr`)).body).toMatchObject({
      name: tour.name,
    });
    expect((await call(key, 'GET', `/tours/${tour.id}?language=invalid-code!`)).status).toBe(400);
  });

  it("shows a channel's booking under the tour name it was sold with", async () => {
    const { client, tour, departure, key } = await shop(10);
    const made = await book(key, departure.id);

    await client.tours.update({ id: tour.id, name: 'Renamed and republished' });
    await client.tours.publishChanges({ id: tour.id });

    const got = await call(key, 'GET', `/bookings/${String(made.body.id)}`);

    expect(got.body).toMatchObject({ tourName: tour.name });
  });
});
