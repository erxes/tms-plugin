import type { APIRequestContext } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

/** The website's server calling the website API with its portal token. */
const website = (request: APIRequestContext, pluginURL: string, token: string) => ({
  get: async (path: string) =>
    request.get(`${pluginURL}/portal/v1${path}`, { headers: { 'x-portal-token': token } }),
  post: async (path: string, data: unknown) =>
    request.post(`${pluginURL}/portal/v1${path}`, {
      headers: { 'x-portal-token': token },
      data,
    }),
});

test('a member opens a website channel and sets what its portal may do, the website books with its portal key, and the channel switched off stops it', async ({
  page,
  api,
  tms,
  pluginURL,
}) => {
  const departure = await openDeparture(tms, 6);
  const tour = await tms.tours.get({ id: departure.tourId });
  const name = `Вэбсайт ${unique()}`;

  // The channel, from the channels page.
  await page.goto('/tms/channels');
  await page.getByRole('button', { name: 'Шинэ суваг' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Суваг үүсгэх' }).click();
  await expect
    .poll(async () => (await tms.channels.list({ search: name })).items)
    .toMatchObject([{ name, kind: 'api' }]);

  // It sells the tour.
  await openTab(page, 'Борлуулах аялал');
  await page.getByRole('button', { name: 'Шинэ жагсаалт' }).click();
  await page.getByRole('button', { name: /^Аялал/ }).click();
  await page.getByPlaceholder('Хайх').fill(tour.code);
  await page.getByRole('option', { name: new RegExp(tour.name) }).click();
  await page.getByRole('button', { name: 'Жагсаалтад нэмэх' }).click();
  await expect(page.getByRole('cell', { name: tour.name })).toBeVisible();

  // Its portal may hold and book; the member sets it in Mongolian.
  await openTab(page, 'Порталын эрх');
  await page.getByRole('checkbox', { name: 'Барих, захиалах, цуцлах' }).check();
  await page.getByRole('checkbox', { name: 'Захиалга баталгаажуулах' }).check();
  await page.getByRole('button', { name: 'Хадгалах' }).click();
  await expect
    .poll(async () => (await tms.channels.list({ search: name })).items)
    .toMatchObject([{ portalScopes: ['catalog:read', 'bookings:write', 'bookings:confirm'] }]);
  await expectAccessible(page);

  // The website's server gets a portal key for the channel's portal and trades it at core.
  const [channel] = (await tms.channels.list({ search: name })).items;
  const portalId = (await tms.channels.get({ id: channel?.id ?? '' })).portalId ?? '';
  const made = await api.portals.createKey({ id: portalId, name: 'Вэбсайтын сервер' });
  const { accessToken } = await api.portalAuth.token({ key: made.secret });

  // The website finds the departure, holds two seats and books them.
  const shop = website(page.request, pluginURL, accessToken);
  const departures = await shop.get(`/departures?tourId=${tour.id}`);

  expect(departures.status()).toBe(200);
  expect(JSON.stringify(await departures.json())).toContain(departure.id);

  const hold = await shop.post('/capacity-holds', { departureId: departure.id, seats: 2 });

  expect(hold.status()).toBe(200);

  const held: unknown = await hold.json();
  const holdId = held && typeof held === 'object' && 'id' in held ? String(held.id) : '';

  const booked = await shop.post(`/capacity-holds/${holdId}/confirm`, {
    contactName: 'Энхжин Сүх',
    contactEmail: `enkhjin.${unique()}@example.mn`,
    passengers: [{ firstName: 'Энхжин' }, { firstName: 'Тэмүүжин' }],
  });

  expect(booked.status()).toBe(200);
  await expect
    .poll(async () => (await tms.bookings.list({ departureId: departure.id })).items)
    .toMatchObject([{ channelName: name, customerName: 'Энхжин Сүх' }]);

  // Switched off, the channel's portal stops at once.
  await tms.channels.update({ id: channel?.id ?? '', active: false });
  expect((await shop.get('/tours')).status()).toBe(401);
});
