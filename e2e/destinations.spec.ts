import { expect, expectAccessible, test, unique } from './fixtures.ts';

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
  await page.getByRole('textbox', { name: 'Тайлбар' }).fill('Элсэн манхан.');

  const picture = page.getByRole('group', { name: 'Зураг' });

  await picture
    .locator('input[type=file]')
    .setInputFiles({ name: 'khongor.png', mimeType: 'image/png', buffer: PIXEL });
  await expect(picture.locator('img')).toHaveCount(1);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Очих газар нэмэх' }).click();
  await expect
    .poll(async () => (await tms.destinations.list({ search: name })).items)
    .toMatchObject([
      { name, description: 'Элсэн манхан.', active: true, tours: 0, imageId: expect.any(String) },
    ]);
  await expect(page.getByRole('row').filter({ hasText: name }).locator('img')).toHaveCount(1);

  // The tour builder offers it, with its picture, as the member types.
  const tour = await tms.tours.create({ name: `Говь ${tag}`, durationDays: 2, currency: 'MNT' });

  await page.goto(`/tms/tours/${tour.id}/builder`);
  await page
    .getByRole('navigation', { name: 'Аялал бүтээх алхмууд' })
    .getByRole('button', { name: /Чиглэл ба ангилал/ })
    .click();
  await page.getByPlaceholder('Газар сонгох эсвэл бичих').fill(tag);

  const offered = page.getByRole('list', { name: 'Очих газар сонгох' }).getByRole('button', {
    name,
  });

  await expect(offered.locator('img')).toHaveCount(1);
  await offered.click();
  await expect(page.getByRole('list', { name: 'Очих газрууд' })).toContainText(name);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Чиглэл хадгалах' }).click();
  await expect
    .poll(async () => (await tms.tours.get({ id: tour.id })).destinations)
    .toEqual([name]);
  await expect
    .poll(async () => (await tms.destinations.list({ search: name })).items[0]?.tours)
    .toBe(1);
  expect(errors).toEqual([]);
});
