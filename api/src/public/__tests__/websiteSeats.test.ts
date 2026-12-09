import { expect, it } from 'vite-plus/test';
import { shop, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

it('reports the same seats to staff as the website offers for the requested channel', async () => {
  const { client, channel, key, tour, departure } = await shop(4);
  const query = { tourId: tour.id, websiteChannelId: channel.id };
  const staffSeats = () => client.departures.list(query);
  const websiteSeats = () => call(key, 'GET', `/departures?tourId=${tour.id}`);

  await client.departures.close({ id: departure.id });
  expect((await staffSeats()).items[0]?.websiteSeats).toBe(0);
  expect(await websiteSeats()).toMatchObject({ status: 200, body: { items: [] } });

  await client.departures.open({ id: departure.id });
  expect((await staffSeats()).items[0]?.websiteSeats).toBe(4);
  expect(await websiteSeats()).toMatchObject({
    status: 200,
    body: { items: [{ availableSeats: 4 }] },
  });

  await client.listings.save({
    channelId: channel.id,
    tourId: tour.id,
    departureId: departure.id,
    allocation: 0,
  });
  expect((await staffSeats()).items[0]?.websiteSeats).toBe(0);
  expect(await websiteSeats()).toMatchObject({
    status: 200,
    body: { items: [{ availableSeats: 0 }] },
  });
  expect(
    (await client.departures.list({ tourId: tour.id })).items[0]?.websiteSeats,
  ).toBeUndefined();

  await client.channels.update({ id: channel.id, portalScopes: ['catalog:read'] });
  expect((await staffSeats()).websiteBooking).toBe(false);

  const other = await shop();

  await expect(other.client.departures.list(query)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
