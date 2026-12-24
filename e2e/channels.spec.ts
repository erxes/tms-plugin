import type { APIRequestContext } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { actOnRow, formPanel, openTab } from './records.ts';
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

test('a member opens a website channel and sets in Website API what its website may do, the website books with its portal key, and the channel switched off stops it', async ({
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

  // The panel names the channel's portal and leads to Settings › Website API for it.
  const [channel] = (await tms.channels.list({ search: name })).items;

  await openTab(page, 'Дэлгэрэнгүй');
  await page.getByRole('link', { name: 'Вэбсайтын API тохиргоо' }).click();
  await expect(page).toHaveURL(`/tms/settings/website?channel=${channel?.id ?? ''}`);
  await expect(page.getByRole('button', { name: /Суваг солих/ })).toContainText(name);
  await expect(page.getByRole('switch', { name: 'Вэбсайтын API идэвхтэй' })).toBeChecked();
  await expect(page.getByText('Порталын ID')).toBeVisible();
  await expect(page.getByText('Хаяг ба токен')).toBeVisible();

  // Its website may hold and book; each box saves when ticked.
  const write = page.getByRole('checkbox', { name: /Барих, захиалах, цуцлах/ });
  const confirm = page.getByRole('checkbox', { name: /Захиалга баталгаажуулах/ });

  await write.check();
  await expect(confirm).toBeEnabled();
  await confirm.check();
  await expect
    .poll(async () => (await tms.channels.list({ search: name })).items)
    .toMatchObject([{ portalScopes: ['catalog:read', 'bookings:write', 'bookings:confirm'] }]);
  await expectAccessible(page);

  // The website's server gets a portal key for the channel's portal and trades it at core.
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

  // With the website API switched off, the channel's portal stops at once.
  await page.getByRole('switch', { name: 'Вэбсайтын API идэвхтэй' }).click();
  await expect
    .poll(async () => (await tms.channels.get({ id: channel?.id ?? '' })).active)
    .toBe(false);
  expect((await shop.get('/tours')).status()).toBe(401);
});

test('one switcher keeps the channel across overview, settings and the return to Tours', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 10);
  const first = await tms.channels.create({ name: `Говь ${unique()}`, kind: 'agent' });
  const other = await tms.channels.create({ name: `Орхон ${unique()}`, kind: 'agent' });

  await tms.listings.save({ channelId: first.id, tourId: departure.tourId, allocation: 4 });

  const sale = await tms.bookings.create({
    channelId: first.id,
    departureId: departure.id,
    passengers: [{ firstName: 'Номин' }],
  });

  await tms.bookings.confirm({ id: sale.id });
  await tms.channels.update({ id: other.id, active: false });
  await page.goto('/tms/overview');

  const picker = page.getByRole('button', { name: /Суваг солих/ });

  const select = async (name: string) => {
    await picker.click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
    await expect(picker).toContainText(name);
  };

  const go = (name: string) => page.getByRole('link', { name, exact: true }).click();

  await select(first.name);
  await expect(page.getByRole('row').filter({ hasText: departure.code })).toContainText('1/4');
  await expect(page.getByRole('region', { name: 'Энэ хугацаанд' })).toContainText('Шимтгэл');
  await expect(page.getByRole('link', { name: /Нийтэлсэн аялал/ })).toHaveAttribute(
    'href',
    `/tms/tours?channel=${first.id}`,
  );
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('overview.png') });
  await select(other.name);
  await expect(page.getByText('Энэ хугацаанд хуваарь алга')).toBeVisible();
  await go('Тохиргоо');
  await expect(page).toHaveURL(`/tms/settings/general?channel=${other.id}`);
  await expect(picker).toHaveCount(1);
  await expect(picker).toContainText(other.name);
  await page.screenshot({ path: result.outputPath('general.png') });
  await go('Төлбөр');
  await expect(page).toHaveURL(`/tms/settings/payments?channel=${other.id}`);
  await expect(page.getByRole('switch', { name: 'Өөрийн тохиргоо' })).toBeVisible();
  await go('Вэбсайтын API');

  const api = page.getByRole('switch', { name: 'Вэбсайтын API идэвхтэй' });

  await expect(api).toBeVisible();
  await expect(api).not.toBeChecked();
  await select(first.name);
  await expect(api).toBeChecked();
  await go('Вэбсайт');
  await expect(page).toHaveURL(`/tms/settings/site?channel=${first.id}`);
  await page.reload();
  await expect(picker).toContainText(first.name);
  await page.getByRole('textbox', { name: 'Имэйл' }).fill('gobi@example.test');
  await picker.click();
  await page.getByRole('menuitemradio', { name: other.name }).click();
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(picker).toContainText(first.name);
  await expect(page.getByRole('textbox', { name: 'Имэйл' })).toHaveValue('gobi@example.test');
  await go('Аялал руу буцах');
  await page.getByRole('button', { name: 'Гарах', exact: true }).click();
  await expect(page).toHaveURL(`/tms/overview?channel=${first.id}`);
  await expect(page.getByRole('row').filter({ hasText: departure.code })).toBeVisible();
  await select('Бүх суваг');
  await expect(page).toHaveURL('/tms/overview');
});

test('the terms a channel sells a tour on change from its row, and it stays on sale', async ({
  page,
  tms,
}) => {
  const { tourId } = await openDeparture(tms, 4);
  const { name } = await tms.tours.get({ id: tourId });
  const channel = await tms.channels.create({ name: `Агент ${unique()}`, kind: 'agent' });

  await tms.listings.save({ channelId: channel.id, tourId, allocation: 10 });
  await page.goto(`/tms/channels/${channel.id}?tab=listings`);
  await actOnRow(page, page.getByRole('row').filter({ hasText: name }), 'Засах');

  const panel = formPanel(page);

  await expect(panel.getByRole('spinbutton', { name: 'Суудал' })).toHaveValue('10');
  await panel.getByRole('spinbutton', { name: 'Шимтгэл' }).fill('5');
  await panel.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(panel).toHaveCount(0);
  expect(await tms.listings.list({ channelId: channel.id })).toMatchObject([
    { allocation: 10, commissionPercent: 5, published: true },
  ]);
});
