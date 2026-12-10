import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { shop, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

const Shown = z.object({
  name: z.string(),
  description: z.string(),
  included: z.array(z.string()),
});

const Detail = Shown.extend({
  itinerary: z.array(z.object({ title: z.string(), location: z.string() })),
});

describe('tours in a language', () => {
  it('shows translated fields over the default text, falling back where none is given', async () => {
    const { client, tour, key } = await shop();

    await client.tours.update({ id: tour.id, included: ['Breakfast'] });
    await client.tours.publishChanges({ id: tour.id });
    await client.settings.update({ languages: ['zh', 'de'] });

    const version = await client.itineraries.createDraft({ tourId: tour.id });
    const { days } = await client.itineraries.get({ id: version.id });

    await client.translations.save({
      tourId: tour.id,
      language: 'zh',
      items: [
        { objectType: 'tour', objectId: tour.id, name: '戈壁三日游' },
        { objectType: 'itinerary_day', objectId: days[0]?.id ?? '', title: '第一天' },
      ],
    });

    await client.itineraries.publish({ id: version.id });
    await client.tours.publishChanges({ id: tour.id });

    // Legacy admin writes still work, but published itinerary text belongs to its version.
    await client.translations.save({
      tourId: tour.id,
      language: 'zh',
      items: [{ objectType: 'itinerary_day', objectId: days[0]?.id ?? '', title: '新的一天' }],
    });

    const listed = z
      .object({ items: z.array(Shown) })
      .parse((await call(key, 'GET', '/tours?language=zh')).body);

    expect(listed.items).toEqual([
      expect.objectContaining({
        name: '戈壁三日游',
        description: 'Dunes, canyons and a night in a ger.',
        included: ['Breakfast'],
      }),
    ]);

    const detail = Detail.parse((await call(key, 'GET', `/tours/${tour.id}?language=zh`)).body);

    expect(detail.name).toBe('戈壁三日游');
    expect(detail.itinerary.map((day) => day.title)).toEqual(['第一天', 'Day 2', 'Day 3']);

    // No translation in German yet, no language, or one the organisation doesn't offer: the default.
    for (const query of ['?language=de', '', '?language=fr']) {
      const shown = Detail.parse((await call(key, 'GET', `/tours/${tour.id}${query}`)).body);

      expect(shown.name).toBe('Gobi in three days');
      expect(shown.itinerary.map((day) => day.title)).toEqual(['Day 1', 'Day 2', 'Day 3']);
    }

    expect((await call(key, 'GET', '/tours?language=not a code')).status).toBe(400);
  });
});
