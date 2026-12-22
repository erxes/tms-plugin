import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { itineraryEditor } from './itineraryEditor.ts';

test('save a two-day itinerary in settings and choose it for a new tour', async ({
  page,
  pluginURL,
  tms,
}, info) => {
  const name = `Тэрэлж ${unique()}`;
  const tour = `Тэрэлжийн аялал ${unique()}`;
  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.setViewportSize({ width: 1540, height: 980 });
  await page.goto('/tms/settings/itineraries');
  await page.getByRole('button', { name: 'Шинэ загвар' }).click();
  await page.getByRole('textbox', { name: 'Загварын нэр' }).fill(name);
  const editor = itineraryEditor(page);
  await editor.titles(1).fill('Улаанбаатар — Тэрэлж');
  await page.getByRole('button', { name: 'Өдөр нэмэх', exact: true }).click();
  await editor.titles(2).fill('Мэлхий хад');
  await page.screenshot({ path: info.outputPath('template.png'), animations: 'disabled' });
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Загвар хадгалах' }).click();
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toBeVisible();
  await page.reload();
  await row.getByRole('button', { name: 'Засах' }).click();
  await expect(editor.titles(1)).toHaveValue('Улаанбаатар — Тэрэлж');
  await editor.show(2);
  await expect(editor.titles(2)).toHaveValue('Мэлхий хад');
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(tour);
  const days = page.getByRole('spinbutton', { name: 'Өдөр' });
  await days.fill('4');
  const choose = page.getByRole('button', { name: /^Маршрут/ });
  await choose.click();
  await page.getByPlaceholder('Хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await expect(days).toHaveValue('2');
  await choose.click();
  await page.getByRole('option', { name: 'Загваргүй' }).click();
  await expect(days).toHaveValue('4');
  await choose.click();
  await page.getByPlaceholder('Хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await expect(days).toHaveValue('2');
  await page.screenshot({ path: info.outputPath('pick.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();
  await expect(page).toHaveURL(/\/tms\/tours\/[\w-]+\/builder$/);

  const header = page
    .locator('header')
    .filter({ has: page.getByRole('heading', { name: 'Үндсэн мэдээлэл' }) });

  await expect(header.getByRole('group', { name: 'Агуулгын хэл' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(tour);
  await page.screenshot({ path: info.outputPath('header.png'), animations: 'disabled' });
  await page
    .getByRole('navigation', { name: 'Аялал бүтээх алхмууд' })
    .getByRole('button', { name: /Өдөр бүрийн маршрут/ })
    .click();
  await expect(editor.titles(1)).toHaveValue('Улаанбаатар — Тэрэлж');
  await editor.show(2);
  await expect(editor.titles(2)).toHaveValue('Мэлхий хад');
  const [created] = (await tms.tours.list({ search: tour })).items;
  const [version] = await tms.itineraries.list({ tourId: created?.id ?? '' });
  expect((await tms.itineraries.get({ id: version?.id ?? '' })).days).toMatchObject([
    { title: 'Улаанбаатар — Тэрэлж' },
    { title: 'Мэлхий хад' },
  ]);
});
