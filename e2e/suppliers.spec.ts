import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { act, actOnRow, openTab } from './records.ts';

test('a member adds a supplier as a new erxes company, prices a service, approves it and turns it off', async ({
  page,
  pluginURL,
  tms,
}) => {
  const name = `Хустай бааз ${unique()}`;

  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.goto('/tms/suppliers');
  await page.getByRole('button', { name: 'Шинэ нийлүүлэгч' }).first().click();
  await page.getByRole('button', { name: /^Байгууллага/ }).click();
  await page.getByPlaceholder('erxes-ийн байгууллагаас хайх').fill(name);
  await page.getByRole('option', { name: `“${name}” байгууллага нэмэх` }).click();
  await page.getByRole('textbox', { name: 'Төрөл' }).fill('Жуулчны бааз');
  await page.getByRole('textbox', { name: 'Бүс' }).fill('Төв аймаг');
  await page.getByRole('button', { name: 'Нийлүүлэгч үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.suppliers.list({ search: name })).items)
    .toMatchObject([{ name, type: 'Жуулчны бааз', status: 'pending', currency: 'MNT' }]);

  const [supplier] = (await tms.suppliers.list({ search: name })).items;

  await openTab(page, 'Үйлчилгээ');
  await page.getByRole('button', { name: 'Үйлчилгээ нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Үйлчилгээ' }).fill('Гэрт хоноглох');
  await page.getByRole('spinbutton', { name: 'Хөлс' }).fill('85000');
  await page.getByRole('button', { name: 'Үйлчилгээ нэмэх' }).click();

  await expect(page.getByRole('cell', { name: 'Гэрт хоноглох' })).toBeVisible();
  // Checked once the form closes: erxes-ui's picker trigger in a required form row carries
  // aria-required on a button, which axe refuses (a core gap).
  await expectAccessible(page);
  expect((await tms.suppliers.get({ id: supplier?.id ?? '' })).services).toMatchObject([
    { name: 'Гэрт хоноглох', unitCost: 8_500_000, currency: 'MNT', active: true },
  ]);

  // The form opens with what is saved, and changes only what the member retypes.
  const service = page.getByRole('row', { name: /Гэрт хоноглох/ });

  const pick = (action: string) => actOnRow(page, service, action);

  await pick('Засах');
  await expect(page.getByRole('textbox', { name: 'Үйлчилгээ' })).toHaveValue('Гэрт хоноглох');
  await page.getByRole('textbox', { name: 'Үйлчилгээ' }).fill('Гэрт хоноглох, 4 ор');
  await page.getByRole('spinbutton', { name: 'Хөлс' }).fill('95000');
  await page.getByRole('button', { name: 'Хадгалах', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Гэрт хоноглох, 4 ор' })).toBeVisible();
  expect((await tms.suppliers.get({ id: supplier?.id ?? '' })).services).toMatchObject([
    {
      name: 'Гэрт хоноглох, 4 ор',
      category: 'accommodation',
      unitCost: 9_500_000,
      currency: 'MNT',
    },
  ]);

  await pick('Унтраах');
  await expect(service).toContainText('Идэвхгүй');

  const status = async () => (await tms.suppliers.get({ id: supplier?.id ?? '' })).status;

  await act(page, 'Батлах');
  await expect.poll(status).toBe('approved');
  await act(page, 'Идэвхгүй болгох');
  await expect.poll(status).toBe('inactive');
});
