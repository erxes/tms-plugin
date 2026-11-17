import { expect, test, unique } from './fixtures.ts';

test('a member creates a tour, and picks its currency instead of getting the first one', async ({
  page,
  tms,
}) => {
  const name = `Алтайн аялал ${unique()}`;

  await tms.settings.update({ defaultCurrency: null });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await page.getByRole('spinbutton', { name: 'Өдөр' }).fill('3');

  const currency = page.getByRole('button', { name: /^Валют/ });

  await expect(currency).toContainText('Нэгийг сонгох');
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();
  await expect(page.getByText('Нэгийг сонгох').last()).toBeVisible();
  expect((await tms.tours.list({ search: name })).items).toEqual([]);

  await currency.click();
  await page.getByPlaceholder('Хайх').fill('MNT');
  await page.getByRole('option', { name: /MNT/ }).click();
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.tours.list({ search: name })).items)
    .toMatchObject([{ name, durationDays: 3, currency: 'MNT', status: 'draft' }]);
});
