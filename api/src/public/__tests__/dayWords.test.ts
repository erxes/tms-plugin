import { describe, expect, it } from 'vite-plus/test';
import type { Client } from '#/test/helpers.ts';
import { signedIn } from './access.ts';
import { shop, usePortalApi } from './portal.ts';

const { call, asTraveller, book } = usePortalApi();

const titlesOf = (body: Record<string, unknown>, field = 'itinerary') =>
  (Array.isArray(body[field]) ? body[field] : []).map((day: unknown) =>
    typeof day === 'object' && day !== null && 'title' in day ? day.title : null,
  );

/** A new published version of the shop's three days, the first two with English titles. */
const translateDays = async (client: Client, tourId: string) => {
  const draft = await client.itineraries.createDraft({ tourId });

  await client.itineraries.saveDays({
    id: draft.id,
    days: [
      { dayNumber: 1, title: 'Хонгор элс', translations: { en: { title: 'Khongor dunes' } } },
      { dayNumber: 2, title: 'Ёлын ам', translations: { en: { title: 'Yol valley' } } },
      { dayNumber: 3, title: 'Баянзаг' },
    ],
  });
  await client.itineraries.publish({ id: draft.id });
  await client.tours.publishChanges({ id: tourId });

  return draft.id;
};

describe('itinerary days on the website', () => {
  it('serves the days in the language asked, saying when any fall back', async () => {
    const { client, tour, key } = await shop(10);

    await translateDays(client, tour.id);

    const english = await call(key, 'GET', `/tours/${tour.id}?language=en`);

    expect(titlesOf(english.body)).toEqual(['Khongor dunes', 'Yol valley', 'Баянзаг']);
    expect(english.body.fallback).toContain('itinerary');
    expect(JSON.stringify(english.body.itinerary)).not.toContain('translations');

    const own = await call(key, 'GET', `/tours/${tour.id}`);

    expect(titlesOf(own.body)).toEqual(['Хонгор элс', 'Ёлын ам', 'Баянзаг']);
    expect(own.body.fallback).toEqual([]);

    const listed = await call(key, 'GET', '/tours?language=en');

    expect(JSON.stringify(listed.body)).not.toContain('"itinerary"');
  });

  it("shows a traveller their booking's days in the language they read", async () => {
    const { org, client, tour, departure, key, portalId } = await shop(10);

    // A departure runs the version it was opened with, until a member moves it to another.
    await client.departures.update({
      id: departure.id,
      itineraryId: await translateDays(client, tour.id),
    });

    const me = { ...(await signedIn(org, portalId, 'Saraa')), key };
    const made = await book(key, departure.id, 1, me.token);
    const number = String(made.body.number);

    const english = await asTraveller(me, 'GET', `/me/bookings/${number}?language=en`);

    expect(titlesOf(english.body)).toEqual(['Khongor dunes', 'Yol valley', 'Баянзаг']);

    const own = await asTraveller(me, 'GET', `/me/bookings/${number}`);

    expect(titlesOf(own.body)).toEqual(['Хонгор элс', 'Ёлын ам', 'Баянзаг']);

    const refreshed = await asTraveller(me, 'POST', `/me/bookings/${number}/payments/refresh`, {
      language: 'en',
    });

    expect(titlesOf(refreshed.body)).toEqual(['Khongor dunes', 'Yol valley', 'Баянзаг']);
  });
});
