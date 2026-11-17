import type { APIRequestContext } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

/** The website's server calling the Website API with its key. */
const website = (request: APIRequestContext, pluginURL: string, key: string) => ({
  get: async (path: string) =>
    request.get(`${pluginURL}/public/v1${path}`, { headers: { 'x-api-key': key } }),
  post: async (path: string, data: unknown) =>
    request.post(`${pluginURL}/public/v1${path}`, { headers: { 'x-api-key': key }, data }),
});

test('a member opens a website channel with a key, the website books through it, and a revoked key stops it', async ({
  page,
  tms,
  pluginURL,
}) => {
  const departure = await openDeparture(tms, 6);
  const tour = await tms.tours.get({ id: departure.tourId });
  const name = `Вэбсайт ${unique()}`;

  // The channel, from the channels page.
  await page.goto('/tms/channels');
  await page.getByRole('button', { name: 'Шинэ суваг' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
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

  // Its key may hold and book; the member sees what it may do in Mongolian.
  await openTab(page, 'API түлхүүр');
  await page.getByRole('button', { name: 'Шинэ түлхүүр' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill('Вэбсайтын захиалга');
  await page.getByRole('checkbox', { name: 'Барих, захиалах, цуцлах' }).check();
  await page.getByRole('checkbox', { name: 'Захиалга баталгаажуулах' }).check();
  await page.getByRole('button', { name: 'Түлхүүр үүсгэх' }).click();

  const key = (await page.locator('output code').textContent()) ?? '';

  expect(key).toMatch(/^tmsk/);
  await page.getByRole('button', { name: 'Хийгдсэн' }).click();
  await expect(
    page.getByRole('cell', {
      name: 'Аялал ба суудал унших, Барих, захиалах, цуцлах, Захиалга баталгаажуулах',
    }),
  ).toBeVisible();
  await expectAccessible(page);

  // The website finds the departure, holds two seats and books them.
  const shop = website(page.request, pluginURL, key);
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

  // Revoked, the key stops at once.
  await page.getByRole('button', { name: 'Цуцлах' }).click();
  await page.getByRole('button', { name: 'Түлхүүр цуцлах' }).click();
  await expect(page.getByText('Цуцалсан').first()).toBeVisible();
  expect((await shop.get('/tours')).status()).toBe(401);
});
