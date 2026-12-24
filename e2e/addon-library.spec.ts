import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { act, openTab, pickLanguage } from './records.ts';
import { openDeparture } from './tours.ts';

test('a member writes an add-on into the library once and adds it to a tour from its Add-ons tab', async ({
  page,
  tms,
  errors,
}, result) => {
  const tag = unique();
  const name = `Морь унах ${tag}`;
  const dollars = `Хөтөчийн шагнал ${tag}`;
  const departure = await openDeparture(tms, 4);

  // A library item in dollars, which the tögrög tour can't take.
  await tms.addonLibrary.create({ name: dollars, price: 1_000, currency: 'USD' });

  await page.goto('/tms/settings/addons');
  await page.getByRole('button', { name: 'Сангийн шинэ нэмэлт үйлчилгээ' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Тайлбар' }).fill('Малчинтай хоёр цаг.');
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('45');
  await page.getByRole('button', { name: /^Валют/ }).click();
  await page.getByPlaceholder('Хайх').fill('MNT');
  await page.getByRole('option', { name: /MNT/ }).click();
  await pickLanguage(page, 'Англи');
  await page.getByRole('textbox', { name: 'Нэр (EN)' }).fill('Horse riding');
  await page.getByRole('textbox', { name: 'Тайлбар (EN)' }).fill('Two hours with a herder.');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Санд нэмэх' }).click();
  await expect
    .poll(async () => (await tms.addonLibrary.list({ search: name })).items)
    .toMatchObject([{ name, price: 4_500, currency: 'MNT', unit: 'per_passenger', active: true }]);

  await page.goto('/tms/settings/addons');
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('₮45.00');
  await page.screenshot({ path: result.outputPath('addon-library.png') });

  await page.goto(`/tms/tours/${departure.tourId}`);
  await openTab(page, 'Нэмэлт үйлчилгээ');
  await page.getByRole('button', { name: 'Сангаас нэмэх' }).click();
  await page.getByPlaceholder('Сангаас хайх').fill(tag);
  // One in another currency says so, and a click leaves it unticked.
  await page.getByRole('option', { name: new RegExp(dollars, 'u') }).click();
  await expect(page.getByText('USD валютаар, аяллын валют биш')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Аялалд нэмэх' })).toBeDisabled();
  await page.getByRole('option', { name: new RegExp(name, 'u') }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Аялалд 1-г нэмэх' }).click();

  await expect(
    page.getByRole('row', { name: new RegExp(`${name} ₮45\\.00 Аялагч тус бүрд`, 'u') }),
  ).toBeVisible();

  const [added] = await tms.addons.list({ tourId: departure.tourId });

  if (!added) throw new Error('The add-on was not added');

  expect(added).toMatchObject({
    name,
    description: 'Малчинтай хоёр цаг.',
    translations: { en: { name: 'Horse riding', description: 'Two hours with a herder.' } },
    price: 4_500,
    active: true,
  });

  // The tour's copy opens in the side panel; removing it there asks first.
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('tabpanel').last()).toContainText('₮45.00');
  await expect(page.getByRole('tabpanel').last()).toContainText('Horse riding');
  await page.goto(`/tms/tour-addons/${added.id}`);
  await act(page, 'Хасах');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Хасах' }).click();
  await expect.poll(async () => tms.addons.list({ tourId: departure.tourId })).toEqual([]);
  expect(errors).toEqual([]);
});
