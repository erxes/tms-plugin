import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';

const tourWithDays = async (client: Client) => {
  await client.settings.update({ languages: ['zh', 'de'] });

  const tour = await client.tours.create({
    name: 'Gobi',
    durationDays: 2,
    currency: 'MNT',
    description: 'Dunes',
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  const { days } = await client.itineraries.saveDays({
    id: draft.id,
    days: [
      { dayNumber: 1, title: 'Arrive', location: 'Dalanzadgad' },
      { dayNumber: 2, title: 'Dunes' },
    ],
  });

  await client.itineraries.publish({ id: draft.id });

  return { tour, itinerary: draft, days };
};

const dayItem = (objectId: string, title: string) => ({
  objectType: 'itinerary_day' as const,
  objectId,
  title,
});

describe('tour translations', () => {
  it('saves a tour and its days in a language and reads them back', async () => {
    const client = clientAs(newOrg());
    const { tour, itinerary, days } = await tourWithDays(client);
    const [first, second] = days;

    await client.translations.save({
      tourId: tour.id,
      language: 'zh',
      items: [
        { objectType: 'tour', objectId: tour.id, name: '戈壁', included: ['早餐'] },
        dayItem(first?.id ?? '', '抵达'),
        dayItem(second?.id ?? '', '沙丘'),
      ],
    });
    await client.translations.save({
      tourId: tour.id,
      language: 'de',
      items: [{ objectType: 'tour', objectId: tour.id, name: 'Gobi-Reise' }],
    });

    const zh = await client.translations.list({ tourId: tour.id, language: 'ZH' });

    expect(zh.itineraryId).toBe(itinerary.id);
    expect(zh.items).toHaveLength(3);
    expect(zh.items.find((item) => item.objectType === 'tour')).toMatchObject({
      language: 'zh',
      name: '戈壁',
      included: ['早餐'],
      description: '',
    });
    expect(zh.items.find((item) => item.objectId === first?.id)).toMatchObject({ title: '抵达' });

    // An item with nothing translated removes the row.
    await client.translations.save({
      tourId: tour.id,
      language: 'zh',
      items: [dayItem(second?.id ?? '', '')],
    });
    expect(
      (await client.translations.list({ tourId: tour.id, language: 'zh' })).items,
    ).toHaveLength(2);

    await expect(client.translations.remove({ tourId: tour.id, language: 'zh' })).resolves.toEqual({
      tourId: tour.id,
      language: 'zh',
      removed: 2,
    });
    expect((await client.translations.list({ tourId: tour.id, language: 'zh' })).items).toEqual([]);
    expect(
      (await client.translations.list({ tourId: tour.id, language: 'de' })).items,
    ).toHaveLength(1);
  });

  it('refuses a language Settings does not name, and objects that are not the tour', async () => {
    const client = clientAs(newOrg());
    const { tour } = await tourWithDays(client);
    const other = await client.tours.create({ name: 'Altai', durationDays: 1, currency: 'MNT' });

    await expect(
      client.translations.save({
        tourId: tour.id,
        language: 'fr',
        items: [{ objectType: 'tour', objectId: tour.id, name: 'Gobi' }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', data: { language: 'fr' } });
    await expect(
      client.translations.list({ tourId: tour.id, language: 'fr' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.translations.save({
        tourId: tour.id,
        language: 'zh',
        items: [{ objectType: 'tour', objectId: other.id, name: 'Altai' }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(client.settings.update({ languages: ['zh', 'ZH'] })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('carries day translations into a new draft and drops them with the day', async () => {
    const client = clientAs(newOrg());
    const { tour, days } = await tourWithDays(client);
    const [first, second] = days;

    await client.translations.save({
      tourId: tour.id,
      language: 'de',
      items: [dayItem(first?.id ?? '', 'Ankunft'), dayItem(second?.id ?? '', 'Dünen')],
    });

    const draft = await client.itineraries.createDraft({ tourId: tour.id });
    const copied = (await client.itineraries.get({ id: draft.id })).days;

    expect(copied.map((day) => day.id)).not.toContain(first?.id);

    const inDraft = await client.translations.list({
      tourId: tour.id,
      language: 'de',
      itineraryId: draft.id,
    });

    expect(inDraft.items.map((item) => item.title).toSorted()).toEqual(['Ankunft', 'Dünen']);

    // Saving the draft keeps the day sent with its id and drops the one left out.
    const [kept] = copied;

    await client.itineraries.saveDays({
      id: draft.id,
      days: [
        { id: kept?.id, dayNumber: 1, title: 'Arrive' },
        { dayNumber: 2, title: 'New day two' },
      ],
    });
    expect(
      (
        await client.translations.list({ tourId: tour.id, language: 'de', itineraryId: draft.id })
      ).items.map((item) => [item.objectId, item.title]),
    ).toEqual([[kept?.id, 'Ankunft']]);

    // The published version keeps its own.
    expect(
      (await client.translations.list({ tourId: tour.id, language: 'de' })).items,
    ).toHaveLength(2);

    await client.itineraries.removeDraft({ id: draft.id });
    await expect(
      client.translations.list({ tourId: tour.id, language: 'de', itineraryId: draft.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it("keeps each organisation's translations to itself and needs tour edits to change them", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, days } = await tourWithDays(client);

    await client.translations.save({
      tourId: tour.id,
      language: 'zh',
      items: [{ objectType: 'tour', objectId: tour.id, name: '戈壁' }],
    });

    const stranger = clientAs(newOrg());
    const own = await tourWithDays(stranger);

    await expect(
      stranger.translations.list({ tourId: tour.id, language: 'zh' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      stranger.translations.save({
        tourId: own.tour.id,
        language: 'zh',
        items: [dayItem(days[0]?.id ?? '', 'x')],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      stranger.translations.remove({ tourId: tour.id, language: 'zh' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const viewer = clientAs(org, [PERMISSIONS.view]);

    await expect(
      viewer.translations.list({ tourId: tour.id, language: 'zh' }),
    ).resolves.toMatchObject({ items: [{ name: '戈壁' }] });
    await expect(
      viewer.translations.save({
        tourId: tour.id,
        language: 'zh',
        items: [{ objectType: 'tour', objectId: tour.id, name: 'x' }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

it('keeps the upstream and builder deletion scopes independent on the same tour and language', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour, days } = await tourWithDays(client);
  const target = { tourId: tour.id, language: 'en' as const };
  await client.settings.update({ languages: ['en'] });

  const upstream = {
    ...target,
    items: [
      { objectType: 'tour' as const, objectId: tour.id, name: 'Upstream tour' },
      dayItem(days[0]?.id ?? '', 'Upstream day'),
    ],
  };

  await client.translations.save(upstream);
  await client.tourContent.saveTranslation({ ...target, name: 'Builder tour' });

  for (const [caller, code] of [
    [clientAs(org, [PERMISSIONS.view]), 'FORBIDDEN'],
    [clientAs(newOrg()), 'NOT_FOUND'],
  ] as const) {
    await expect(caller.translations.remove(target)).rejects.toMatchObject({ code });
    await expect(caller.tourContent.removeTranslation(target)).rejects.toMatchObject({ code });
  }

  const before = await client.translations.list(target);
  expect(before.items).toHaveLength(2);
  await expect(client.tourContent.removeTranslation(target)).resolves.toEqual(target);
  expect(await client.tourContent.listTranslations({ tourId: tour.id })).toEqual([]);
  expect(await client.translations.list(target)).toEqual(before);

  await client.tourContent.saveTranslation({ ...target, name: 'Builder tour' });
  await expect(client.translations.remove(target)).resolves.toEqual({ ...target, removed: 2 });
  expect((await client.translations.list(target)).items).toEqual([]);
  expect(await client.tourContent.listTranslations({ tourId: tour.id })).toMatchObject([
    { language: 'en', name: 'Builder tour' },
  ]);
});
