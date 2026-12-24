import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { actOnRow } from './records.ts';
import { itineraryEditor } from './itineraryEditor.ts';

// A classic scrollbar takes space from the centred editor when a section opens.
test.use({
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  },
});

test('opening and closing traveller details keeps the day form in place', async ({ page }) => {
  await page.setViewportSize({ width: 1908, height: 940 });
  await page.goto('/tms/settings/itineraries');
  await page.getByRole('button', { name: 'Шинэ загвар' }).click();
  const day = itineraryEditor(page).day(1);
  const toggle = day.getByRole('button', { name: /Цаг ба аялагчид/ });
  const meeting = day.getByRole('textbox', { name: 'Уулзах газар', exact: true });

  for (const width of [1908, 1140]) {
    await page.setViewportSize({ width, height: 940 });
    await expect(toggle).toBeInViewport();
    const before = await toggle.boundingBox();
    await toggle.click();
    await expect(meeting).toBeVisible();
    await expectAccessible(page);
    expect(await toggle.boundingBox()).toEqual(before);
    await toggle.click();
    await expect(meeting).toBeHidden();
    expect(await toggle.boundingBox()).toEqual(before);
  }
});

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
  await actOnRow(page, row, 'Засах');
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

  await expect(header.getByRole('combobox', { name: 'Хэл', exact: true })).toBeVisible();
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

test('catch an unnamed day and keep details when their sections close', async ({ page }, info) => {
  const name = `Говийн аялал ${unique()}`;
  await page.goto('/tms/settings/itineraries');
  await page.getByRole('button', { name: 'Шинэ загвар' }).click();
  const editor = itineraryEditor(page);
  const save = page.getByRole('button', { name: 'Загвар хадгалах' });
  await page.getByRole('textbox', { name: 'Загварын нэр' }).fill(name);
  await page.getByRole('button', { name: 'Өдөр нэмэх', exact: true }).click();
  await expect(editor.titles(2)).toBeFocused();
  await editor.titles(2).fill('Ёлын ам');
  await save.click();
  await expect(editor.titles(1)).toBeFocused();
  await expect(editor.titles(1)).toHaveAttribute('aria-invalid', 'true');
  await editor.titles(1).fill('Цагаан суварга');
  await expect(editor.titles(1)).toHaveAttribute('aria-invalid', 'false');
  const day = editor.day(1);
  // Where they sleep and what they eat are asked at once, with nothing to open.
  const stay = day.getByRole('textbox', { name: 'Байр', exact: true });
  const dinner = day.getByRole('button', { name: 'Оройн хоол' });
  await stay.fill('Жуулчны бааз');
  await dinner.click();

  const sections = [
    { label: /Цаг ба аялагчид/, field: 'Уулзах газар', value: 'Төв талбай' },
    { label: /Нийлүүлэгч, дотоод/, field: 'Дотоод тэмдэглэл', value: 'Жолоочтой холбогдох' },
  ];

  for (const { label, field, value } of sections) {
    const toggle = day.getByRole('button', { name: label });
    const box = day.getByRole('textbox', { name: field, exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await box.fill(value);
    await toggle.click();
    await expect(box).toBeHidden();
    await expect(toggle.getByLabel('Бичсэн')).toBeVisible();
  }

  await save.click();
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toBeVisible();
  await page.reload();
  await actOnRow(page, row, 'Засах');
  await expect(stay).toHaveValue('Жуулчны бааз');
  await expect(dinner).toHaveAttribute('aria-pressed', 'true');

  for (const { label, field, value } of sections) {
    const toggle = day.getByRole('button', { name: label });
    await expect(toggle.getByLabel('Бичсэн')).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(day.getByRole('textbox', { name: field, exact: true })).toHaveValue(value);
  }

  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('details.png'), animations: 'disabled' });
  await day.getByRole('textbox', { name: 'Дотоод тэмдэглэл' }).scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
});

test('write a template day after day and fill the page with it', async ({ page }) => {
  await page.setViewportSize({ width: 1660, height: 1300 });
  await page.goto('/tms/settings/itineraries');
  await page.getByRole('button', { name: 'Шинэ загвар' }).click();
  const editor = itineraryEditor(page);
  await editor.titles(1).fill('Улаанбаатар');

  // The last day's next step is a new day, ready to type in.
  for (const n of [2, 3]) {
    await editor
      .day(n - 1)
      .getByRole('button', { name: 'Дараагийн өдрийг нэмэх' })
      .click();
    await expect(editor.titles(n)).toBeFocused();
    await editor.titles(n).fill(`Говь ${n}`);
  }

  await expect(editor.rail.getByRole('listitem')).toHaveCount(3);
  await expect(editor.row(3)).toContainText('Говь 3');

  // The day reaches the bottom of the page, but for the page's padding.
  const box = await editor.day(3).boundingBox();

  expect(box && 1300 - box.y - box.height).toBeLessThan(60);
});

test('a day is complete when every stop has a title', async ({ page }) => {
  await page.goto('/tms/settings/itineraries');
  await page.getByRole('button', { name: 'Шинэ загвар' }).click();
  const name = `Тэрэлж ${unique()}`;
  await page.getByRole('textbox', { name: 'Загварын нэр' }).fill(name);
  const editor = itineraryEditor(page);
  const progress = editor.rail.getByRole('progressbar');
  await editor.titles(1).fill('Улаанбаатар');
  await expect(progress).toHaveAttribute('value', '1');
  await editor.day(1).getByRole('button', { name: 'Зогсоол нэмэх' }).click();
  const next = editor.titles(1).nth(1);
  await expect(next).toBeFocused();
  await expect(progress).toHaveAttribute('value', '0');
  await next.fill('Тэрэлж');
  await expect(progress).toHaveAttribute('value', '1');
  await expect(editor.row(1)).toContainText('Улаанбаатар · Тэрэлж');
  await page.getByRole('button', { name: 'Загвар хадгалах' }).click();
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toBeVisible();
  await page.reload();
  await actOnRow(page, row, 'Засах');
  await expect(editor.titles(1).first()).toHaveValue('Улаанбаатар');
  await expect(next).toHaveValue('Тэрэлж');
  await expect(progress).toHaveAttribute('value', '1');
});

test('step five can start from a longer template without changing the tour length', async ({
  page,
  tms,
}) => {
  const name = `Говь ${unique()}`;
  await tms.itineraryTemplates.save({
    name,
    durationDays: 2,
    contentLanguage: 'mn',
    days: [
      { dayNumber: 1, title: 'Ёлын ам' },
      { dayNumber: 2, title: 'Хонгор элс' },
    ],
  });
  const tour = await tms.tours.create({ name, currency: 'MNT', durationDays: 1 });
  await page.goto(`/tms/tours/${tour.id}/builder?step=itinerary`);
  await page.getByRole('button', { name: /^Маршрутын загвар/ }).click();
  await page.getByPlaceholder('Хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Маршрут 2 өдөртэй');
  await dialog.getByRole('button', { name: 'Загвар ашиглах' }).click();
  const editor = itineraryEditor(page);
  await expect(editor.titles(1)).toHaveValue('Ёлын ам');
  await editor.show(2);
  await expect(editor.titles(2)).toHaveValue('Хонгор элс');
  await editor.save.click();
  await expect(page.getByText('Хадгалаагүй өөрчлөлт', { exact: true })).toBeHidden();
  expect((await tms.tours.get({ id: tour.id })).durationDays).toBe(1);
  await page.reload();
  await editor.show(2);
  await expect(editor.titles(2)).toHaveValue('Хонгор элс');
});
