import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { serveApi } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

/** A published tour with a new draft itinerary version, as staff start changing its days. */
const withDraft = async (client: Client) => {
  const { tour } = await openDeparture(client);
  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  return { tour, draft };
};

describe('itinerary day pictures', () => {
  it('adds, words, orders and removes pictures on a draft day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { draft } = await withDraft(client);
    const [one, two] = [addFile(org), addFile(org)];

    const first = await client.dayMedia.add({
      itineraryId: draft.id,
      dayNumber: 1,
      fileId: one.id,
      altMn: 'Хонгор элс',
    });

    const second = await client.dayMedia.add({
      itineraryId: draft.id,
      dayNumber: 1,
      fileId: two.id,
    });

    await client.dayMedia.update({ id: second.id, altMn: 'Ёлын ам', altEn: 'Yolyn Am' });

    const ordered = await client.dayMedia.reorder({
      itineraryId: draft.id,
      dayNumber: 1,
      ids: [second.id, first.id],
    });

    expect(ordered.map((picture) => [picture.id, picture.altMn])).toEqual([
      [second.id, 'Ёлын ам'],
      [first.id, 'Хонгор элс'],
    ]);
    await expect(client.dayMedia.remove({ id: first.id })).resolves.toEqual({
      id: first.id,
      fileId: one.id,
      stillUsed: false,
    });
  });

  it('keeps a published version’s pictures as they were, and copies them to the next draft', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, draft } = await withDraft(client);

    const picture = await client.dayMedia.add({
      itineraryId: draft.id,
      dayNumber: 2,
      fileId: addFile(org).id,
      altMn: 'Гэр',
    });

    await client.itineraries.saveDays({
      id: draft.id,
      days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
    });
    await client.itineraries.publish({ id: draft.id });

    await expect(client.dayMedia.update({ id: picture.id, altMn: 'Changed' })).rejects.toThrow(
      'A published itinerary never changes',
    );
    await expect(
      withOrg(org, (tx) =>
        tx.execute(sql`delete from tms_itinerary_day_media where id = ${picture.id}`),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'tms_itineraries_published' } });

    const next = await client.itineraries.createDraft({ tourId: tour.id });

    await expect(client.dayMedia.list({ itineraryId: next.id })).resolves.toMatchObject([
      { dayNumber: 2, fileId: picture.fileId, altMn: 'Гэр' },
    ]);

    // The file is still on the published version, so removing the copy keeps it in core.
    const [copy] = await client.dayMedia.list({ itineraryId: next.id });

    await expect(client.dayMedia.remove({ id: copy?.id ?? '' })).resolves.toMatchObject({
      stillUsed: true,
    });
  });

  it('drops the pictures of a day the draft no longer has, and says which files nothing uses', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, draft } = await withDraft(client);
    const dropped = addFile(org);
    const kept = addFile(org);
    const elsewhere = addFile(org);

    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 2, fileId: dropped.id });
    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 3, fileId: elsewhere.id });
    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 1, fileId: kept.id });
    // Also the tour's own picture: dropping day 3 leaves it in core.
    await client.media.add({ tourId: tour.id, fileId: elsewhere.id, altMn: 'Манхан' });

    const saved = await client.itineraries.saveDays({
      id: draft.id,
      days: [{ dayNumber: 1, title: 'Only day' }],
    });

    expect(saved.released).toEqual([dropped.id]);
    expect(saved.pictures.map(({ fileId }) => fileId)).toEqual([kept.id]);

    await expect(client.dayMedia.list({ itineraryId: draft.id })).resolves.toMatchObject([
      { dayNumber: 1, fileId: kept.id },
    ]);
    await expect(client.itineraries.removeDraft({ id: draft.id })).resolves.toEqual({
      id: draft.id,
      released: [kept.id],
    });
  });

  it('previews day pictures in either language, falling back to the tour’s own', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, draft } = await withDraft(client);

    await client.dayMedia.add({
      itineraryId: draft.id,
      dayNumber: 1,
      fileId: addFile(org).id,
      altMn: 'Тэмээ',
      captionEn: 'Camels at dawn',
    });
    await client.itineraries.saveDays({
      id: draft.id,
      days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
    });
    await client.itineraries.publish({ id: draft.id });

    await expect(client.tours.preview({ id: tour.id, language: 'en' })).resolves.toMatchObject({
      itineraryId: draft.id,
      dayPictures: [{ dayNumber: 1, alt: 'Тэмээ', caption: 'Camels at dawn' }],
    });
  });

  it('needs alt text in the tour’s language on every picture that is not decoration', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, draft } = await withDraft(client);

    const needs = async () =>
      (await client.tours.publishCheck({ id: tour.id })).find(
        (check) => check.need === 'pictureAlt',
      )?.met;

    const cover = await client.media.add({
      tourId: tour.id,
      fileId: addFile(org).id,
      altEn: 'Dunes',
    });

    expect(await needs()).toBe(false);
    await expect(client.tours.publishChanges({ id: tour.id })).rejects.toThrow(
      'alt text on every picture that is not decoration',
    );

    await client.media.update({ id: cover.id, decorative: true });
    expect(await needs()).toBe(true);

    // A day picture counts once its version is published.
    await client.dayMedia.add({ itineraryId: draft.id, dayNumber: 1, fileId: addFile(org).id });
    await client.itineraries.saveDays({
      id: draft.id,
      days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
    });
    expect(await needs()).toBe(true);
    await client.itineraries.publish({ id: draft.id });
    expect(await needs()).toBe(false);
  });
});
