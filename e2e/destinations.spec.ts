import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { pickLanguage } from './records.ts';

/** A 1×1 PNG: core takes it as a picture. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('a member adds a destination with a picture in settings, then picks it in the tour builder', async ({
  page,
  tms,
  errors,
}) => {
  const tag = unique();
  const name = `Хонгор ${tag}`;

  await page.goto('/tms/settings/destinations');
  await page.getByRole('button', { name: 'Шинэ очих газар' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Тайлбар ба зургууд' }).click();
  await page.getByRole('textbox', { name: 'Тайлбар' }).fill('Элсэн манхан.');

  const picture = page.getByRole('group', { name: 'Зураг' });

  await picture
    .locator('input[type=file]')
    .setInputFiles({ name: 'khongor.png', mimeType: 'image/png', buffer: PIXEL });
  await expect(picture.locator('img')).toHaveCount(1);
  await expectAccessible(page);

  // Its English words, on the same form. A save without its own name goes back to that field.
  const own = page.getByRole('textbox', { name: 'Нэр', exact: true });
  const create = page.getByRole('button', { name: 'Очих газар нэмэх' });

  await own.fill('');
  await pickLanguage(page, 'Англи');
  await page.getByRole('textbox', { name: 'Нэр (EN)' }).fill('Khongor dunes');
  await create.click();
  await own.fill(name);
  await create.click();
  await expect
    .poll(async () => (await tms.destinations.list({ search: name })).items)
    .toMatchObject([
      {
        name,
        description: 'Элсэн манхан.',
        translations: { en: { name: 'Khongor dunes' } },
        active: true,
        tours: 0,
        imageId: expect.any(String),
      },
    ]);
  await expect(page.getByRole('row').filter({ hasText: name }).locator('img')).toHaveCount(1);

  // The tour builder's picker offers it, with its picture, as the member searches.
  const tour = await tms.tours.create({ name: `Говь ${tag}`, durationDays: 2, currency: 'MNT' });

  await page.goto(`/tms/tours/${tour.id}/builder`);
  await page
    .getByRole('navigation', { name: 'Аялал бүтээх алхмууд' })
    .getByRole('button', { name: /Очих газар ба ангилал/ })
    .click();
  await page.getByRole('button', { name: 'Сангаас нэмэх' }).click();
  await page.getByPlaceholder('Очих газар хайх').fill(tag);

  const offered = page.getByRole('option', { name: new RegExp(name, 'u') });

  await expect(offered.locator('img')).toHaveCount(1);
  await offered.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('row').filter({ hasText: name }).locator('img')).toHaveCount(1);
  await expectAccessible(page);
  await expect
    .poll(async () => (await tms.tours.get({ id: tour.id })).destinations)
    .toEqual([name]);
  await expect
    .poll(async () => (await tms.destinations.list({ search: name })).items[0]?.tours)
    .toBe(1);
  expect(errors).toEqual([]);
});

test('tour detail saves ordered destinations, category and currency from the pickers', async ({
  page,
  tms,
  errors,
}, info) => {
  const tag = unique();
  const first = `Хонгор ${tag}`;
  const second = `Ёлын ам ${tag}`;
  const category = `Говийн аялал ${tag}`;
  await tms.destinations.create({ name: first });
  await tms.destinations.create({ name: second });
  await tms.tourCategories.create({ name: category });

  const tour = await tms.tours.create({
    name: `Говь ${tag}`,
    durationDays: 3,
    currency: 'MNT',
    destinations: [first],
  });

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('button', { name: first }).click();
  await page.getByPlaceholder('Очих газар хайх').fill(tag);
  await page.getByRole('option', { name: new RegExp(second) }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Ангилалгүй' }).click();
  await page.getByPlaceholder('Ангилал хайх').fill(tag);
  await page.getByRole('option', { name: new RegExp(category) }).click();
  await page.getByRole('button', { name: 'Валют MNT', exact: true }).click();
  await page.getByPlaceholder('Хайх', { exact: true }).fill('USD');
  await page.getByRole('option', { name: 'USD', exact: true }).click();
  await expect
    .poll(() => tms.tours.get({ id: tour.id }))
    .toMatchObject({ destinations: [first, second], category, currency: 'USD' });
  await page.reload();
  await expect(page.getByRole('button', { name: [first, second].join(', ') })).toBeVisible();
  await expect(page.getByRole('button', { name: category })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Валют USD', exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('places.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});
