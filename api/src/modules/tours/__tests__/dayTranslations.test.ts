import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';
import { enquiryFor } from '#/test/sales.ts';

serveApi();

const KHONGOR = {
  dayNumber: 1,
  title: 'Хонгор элс',
  description: 'Манхан руу авирна.',
  location: 'Сэврэй',
  activities: ['Тэмээ унах'],
  accommodation: 'Гэр бааз',
  transport: 'Жийп',
};

const KHONGOR_EN = {
  title: 'Khongor dunes',
  description: 'Climb the dunes.',
  location: 'Sevrei',
  activities: ['Camel ride'],
  accommodation: 'Ger camp',
};

/** A two-day tour written in Mongolian, with a draft whose days have English words. */
const translatedDraft = async (client: Client) => {
  const tour = await client.tours.create({ name: 'Говь', durationDays: 2, currency: 'MNT' });
  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  const saved = await client.itineraries.saveDays({
    id: draft.id,
    days: [
      { ...KHONGOR, translations: { en: { ...KHONGOR_EN, transport: '' } } },
      { dayNumber: 2, title: 'Ёлын ам', translations: { en: { title: 'Yol valley' }, mn: {} } },
    ],
  });

  return { tour, draft, saved };
};

describe('itinerary days in the other language', () => {
  it('keeps the words given for each day, leaving out what is empty', async () => {
    const client = clientAs(newOrg());
    const { draft, saved } = await translatedDraft(client);

    const expected = [{ en: KHONGOR_EN }, { en: { title: 'Yol valley' } }];

    expect(saved.days.map((day) => day.translations)).toEqual(expected);
    expect(
      (await client.itineraries.get({ id: draft.id })).days.map((day) => day.translations),
    ).toEqual(expected);
  });

  it("refuses words in the tour's own language, changing nothing", async () => {
    const client = clientAs(newOrg());
    const { draft } = await translatedDraft(client);

    await expect(
      client.itineraries.saveDays({
        id: draft.id,
        days: [{ dayNumber: 1, title: 'Говь', translations: { mn: { title: 'Говь' } } }],
      }),
    ).rejects.toThrow('The tour is written in Mongolian: change its own text instead');
    expect((await client.itineraries.get({ id: draft.id })).days).toHaveLength(2);
  });

  it('shows the days in the language read, and says when any of their words fall back', async () => {
    const client = clientAs(newOrg());
    const { tour, draft } = await translatedDraft(client);

    await client.itineraries.publish({ id: draft.id });

    const english = await client.tours.preview({ id: tour.id, language: 'en' });

    expect(english.days).toEqual([
      expect.objectContaining({ ...KHONGOR_EN, transport: 'Жийп' }),
      expect.objectContaining({ title: 'Yol valley', description: '' }),
    ]);
    expect(english.fallback).toContain('itinerary');
    expect(english.days[0]).not.toHaveProperty('translations');
    expect(english.days[0]).not.toHaveProperty('notes');

    const own = await client.tours.preview({ id: tour.id, language: 'mn' });

    expect(own.days.map((day) => day.title)).toEqual(['Хонгор элс', 'Ёлын ам']);
    expect(own.fallback).not.toContain('itinerary');
  });

  it('carries the words into the next version and keeps the published one as it was', async () => {
    const client = clientAs(newOrg());
    const { tour, draft, saved } = await translatedDraft(client);

    await client.itineraries.publish({ id: draft.id });

    const next = await client.itineraries.createDraft({ tourId: tour.id });
    const copied = await client.itineraries.get({ id: next.id });

    expect(copied.days.map((day) => day.translations)).toEqual(
      saved.days.map((day) => day.translations),
    );

    const changed = await client.itineraries.saveDays({
      id: next.id,
      days: [
        { ...KHONGOR, translations: { en: { ...KHONGOR_EN, transport: 'Jeep' } } },
        { dayNumber: 2, title: 'Ёлын ам', translations: { en: { title: 'Yol valley' } } },
      ],
    });

    await client.itineraries.publish({ id: next.id });

    expect(changed.days[0]?.translations.en?.transport).toBe('Jeep');
    expect((await client.itineraries.get({ id: draft.id })).days[0]?.translations).toEqual({
      en: KHONGOR_EN,
    });
    expect((await client.tours.preview({ id: tour.id, language: 'en' })).fallback).not.toContain(
      'itinerary',
    );
  });

  it('keeps the tour in its language while its latest days have words in the other', async () => {
    const client = clientAs(newOrg());
    const { tour, draft } = await translatedDraft(client);

    await client.itineraries.publish({ id: draft.id });
    await expect(client.tours.update({ id: tour.id, contentLanguage: 'en' })).rejects.toThrow(
      'The itinerary has English days: start a version without them',
    );

    const plain = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({
      id: plain.id,
      days: [KHONGOR, { dayNumber: 2, title: 'Ёлын ам' }],
    });
    await client.itineraries.publish({ id: plain.id });
    await expect(
      client.tours.update({ id: tour.id, contentLanguage: 'en' }),
    ).resolves.toMatchObject({ contentLanguage: 'en' });
  });

  it('lets only members who change tours write the days in another language', async () => {
    const org = newOrg();
    const { draft } = await translatedDraft(clientAs(org));
    const viewer = clientAs(org, [PERMISSIONS.view]);

    expect((await viewer.itineraries.get({ id: draft.id })).days[0]?.translations).toEqual({
      en: KHONGOR_EN,
    });
    await expect(
      viewer.itineraries.saveDays({
        id: draft.id,
        days: [{ ...KHONGOR, translations: { en: { title: 'Not allowed' } } }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it("starts a quotation from the tour's programme in its own words only", async () => {
    const client = clientAs(newOrg());
    const { tour, draft } = await translatedDraft(client);

    await client.itineraries.publish({ id: draft.id });

    const enquiry = await enquiryFor(client, { tourId: tour.id });
    const quotation = await client.quotations.create({ enquiryId: enquiry.id });

    expect(quotation.days.map((day) => day.title)).toEqual(['Хонгор элс', 'Ёлын ам']);
    expect(quotation.days[0]).not.toHaveProperty('translations');
  });
});

describe('translating a draft without its editor', () => {
  it("sets each day's words and leaves the day's own fields as saved", async () => {
    const client = clientAs(newOrg());
    const { draft, saved } = await translatedDraft(client);
    const [first, second] = saved.days;

    const after = await client.itineraries.saveTranslations({
      id: draft.id,
      language: 'en',
      daysToken: saved.daysToken,
      days: [
        { id: first?.id ?? '', words: { title: 'Khongor sand dunes', transport: 'Jeep' } },
        { id: second?.id ?? '', words: {} },
      ],
    });

    expect(after.days.map(({ title, translations }) => ({ title, translations }))).toEqual([
      {
        title: 'Хонгор элс',
        translations: { en: { title: 'Khongor sand dunes', transport: 'Jeep' } },
      },
      { title: 'Ёлын ам', translations: {} },
    ]);

    await expect(
      client.itineraries.saveTranslations({
        id: draft.id,
        language: 'en',
        daysToken: saved.daysToken,
        days: [],
      }),
    ).rejects.toThrow('The saved itinerary changed');
    await expect(
      client.itineraries.saveTranslations({ id: draft.id, language: 'mn', days: [] }),
    ).rejects.toThrow('change its own text instead');
  });
});
