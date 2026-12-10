import { expect, it } from 'vite-plus/test';
import { addFile } from '#/test/fake-files.ts';
import { browserToken, guestOrder, idOf, keyOf, sender, signedIn, sites } from './access.ts';
import { shop, usePortalApi } from './portal.ts';

const { at, call, book, asTraveller } = usePortalApi();
const send = sender(() => at.base);

it('keeps published day guidance and ordered photo metadata bound to the booking', async () => {
  const { client, org, tour, departure, key, portalId, browser, other } = await sites();
  const [lake, camp, track] = [addFile(org), addFile(org), addFile(org)];
  const version = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({
    id: version.id,
    days: [
      {
        dayNumber: 1,
        title: 'Нуур',
        meetingPoint: 'Гол хаалга',
        meetingTime: '08:00',
        preparation: 'Ус авчраарай.',
        safety: 'Шаттай.',
        notes: 'Supplier only',
        translations: { en: { title: 'Lake', meetingPoint: 'Main gate' } },
      },
      { dayNumber: 2, title: 'Хоёр' },
      { dayNumber: 3, title: 'Гурав' },
    ],
  });
  await client.dayMedia.add({
    itineraryId: version.id,
    dayNumber: 1,
    fileId: lake.id,
    altMn: 'Нуур',
    altEn: 'Lakeshore',
    captionEn: 'Photo by Test Author · CC BY 4.0 · cropped',
  });
  await client.dayMedia.add({
    itineraryId: version.id,
    dayNumber: 1,
    fileId: camp.id,
    altMn: 'Гэр',
    altEn: 'Ger camp',
  });

  await client.itineraries.publish({ id: version.id });
  await client.tours.publishChanges({ id: tour.id });
  await client.departures.update({ id: departure.id, itineraryId: version.id });

  const guest = await send(browser, 'POST', '/bookings', { body: guestOrder(departure.id) });
  expect(guest.status).toBe(200);
  const itinerary = `/bookings/${idOf(guest)}/itinerary?language=en`;
  const proof = { key: keyOf(guest) };
  const purchased = await send(browser, 'GET', itinerary, proof);
  expect(purchased.status).toBe(200);
  expect(purchased.body).toMatchObject({
    itinerary: [
      {
        title: 'Lake',
        meetingPoint: 'Main gate',
        meetingTime: '08:00',
        preparation: 'Ус авчраарай.',
      },
      expect.any(Object),
      expect.any(Object),
    ],
    dayPictures: [
      {
        fileId: lake.id,
        alt: 'Lakeshore',
        caption: 'Photo by Test Author · CC BY 4.0 · cropped',
      },
      { fileId: camp.id, alt: 'Ger camp' },
    ],
    itineraryFallback: true,
    itineraryLanguage: 'mn',
  });
  expect(JSON.stringify(purchased.body)).not.toContain('Supplier only');
  expect((await send(browser, 'GET', itinerary.replace('=en', '=mn'), proof)).body).toMatchObject({
    dayPictures: [
      { alt: 'Нуур', caption: 'Photo by Test Author · CC BY 4.0 · cropped' },
      { alt: 'Гэр' },
    ],
    itineraryFallback: true,
    itineraryLanguage: 'en',
  });

  const owner = { ...(await signedIn(org, portalId)), key };
  const accountBooking = await book(key, departure.id, 1, owner.token);
  const account = `/me/bookings/${String(accountBooking.body.number)}`;
  expect((await asTraveller(owner, 'GET', `${account}?language=en`)).body).toMatchObject(
    purchased.body,
  );

  const next = await client.itineraries.createDraft({ tourId: tour.id });
  const draft = await client.itineraries.get({ id: next.id });
  const [first, second] = draft.pictures;

  if (!first || !second) throw new Error('The draft should inherit its day photos');

  await client.dayMedia.remove({ id: first.id });
  await client.dayMedia.update({ id: second.id, captionEn: 'New crop and credit' });
  await client.dayMedia.add({
    itineraryId: next.id,
    dayNumber: 1,
    fileId: track.id,
    altMn: 'Зам',
    altEn: 'Track',
  });
  const current = await client.itineraries.get({ id: next.id });
  await client.itineraries.saveDays({
    id: next.id,
    days: current.days.map((day) =>
      day.dayNumber === 1
        ? {
            ...day,
            translations: { en: { title: 'New lake route' } },
          }
        : day,
    ),
  });

  await client.itineraries.publish({ id: next.id });

  const early = await client.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 4,
  });

  expect(early.itineraryId).toBe(version.id);
  await client.tours.publishChanges({ id: tour.id });

  const newDeparture = await client.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 4,
  });

  expect(newDeparture.itineraryId).toBe(next.id);
  await client.departures.open({ id: newDeparture.id });

  const newBooking = await book(key, newDeparture.id);

  const newProgramme = await call(
    key,
    'GET',
    `/bookings/${idOf(newBooking)}/itinerary?language=en`,
  );

  expect(newProgramme.status).toBe(200);
  expect(newProgramme.body).toMatchObject({
    itinerary: [{ title: 'New lake route' }, expect.any(Object), expect.any(Object)],
    dayPictures: [{ fileId: camp.id }, { fileId: track.id }],
  });

  const latest = await call(key, 'GET', `/tours/${tour.id}?language=en`);
  expect(latest.body).toMatchObject({
    itinerary: [{ title: 'New lake route' }, expect.any(Object), expect.any(Object)],
    dayPictures: [{ caption: 'New crop and credit' }, { alt: 'Track' }],
  });
  expect((await send(browser, 'GET', itinerary, proof)).body).toEqual(purchased.body);
  expect((await asTraveller(owner, 'GET', `${account}?language=en`)).body).toMatchObject(
    purchased.body,
  );

  const guestPhoto = `/bookings/${idOf(guest)}/itinerary-images/${lake.id}`;
  expect((await send(browser, 'GET', guestPhoto)).status).toBe(404);
  expect((await send(other.browser, 'GET', guestPhoto, proof)).status).toBe(404);
  expect((await send(browser, 'GET', guestPhoto.replace(lake.id, track.id), proof)).status).toBe(
    404,
  );

  const outsider = await shop();
  const foreignBrowser = await browserToken(outsider.org, outsider.portalId);
  expect((await send(foreignBrowser, 'GET', guestPhoto, proof)).status).toBe(404);

  const differentTraveller = { ...(await signedIn(org, portalId)), key };
  expect(
    (await asTraveller(differentTraveller, 'GET', `${account}/itinerary-images/${lake.id}`)).status,
  ).toBe(404);
});
