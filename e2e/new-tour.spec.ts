import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { picture } from './tours.ts';

test('new tour checks limits and keeps optional fields when their sections close', async ({
  page,
  pluginURL,
  tms,
}, info) => {
  const tag = unique();
  const name = `Тэрэлж ${tag}`;
  const destination = `Горхи ${tag}`;
  const category = `Явган аялал ${tag}`;
  const description = 'Мэлхий хад хүртэл алхана.';

  await tms.destinations.create({ name: destination });
  await tms.tourCategories.create({ name: category });
  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  const title = page.getByRole('textbox', { name: 'Нэр' });
  const group = page.getByRole('spinbutton', { name: 'Бүлгийн дээд хэмжээ' });
  const submit = page.getByRole('button', { name: 'Аялал үүсгэх' });
  const places = page.getByRole('button', { name: /Очих газар ба ангилал/ });
  const content = page.getByRole('button', { name: /Тайлбар ба зургууд/ });
  const details = page.getByRole('textbox', { name: 'Тайлбар' });

  await expect(title).toBeFocused();
  await expect(details).toBeHidden();
  await expect(page.getByRole('button', { name: /^Валют/ })).toContainText('MNT');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('new-tour.png') });
  await title.fill('   ');
  await group.fill('10001');
  await submit.click();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Хамгийн ихдээ 10000')).toBeVisible();
  await title.fill(name);
  await group.fill('12');
  await expect(group).not.toHaveAttribute('aria-invalid', 'true');
  await expect(title).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Хамгийн ихдээ 10000')).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'Өдөр' }).fill('3');
  await places.click();
  await page.getByRole('button', { name: 'Очих газрууд' }).click();
  await page.getByPlaceholder('Очих газар хайх').fill(tag);
  await page.getByRole('option', { name: new RegExp(destination) }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Ангилал/ }).click();
  await page.getByPlaceholder('Ангилал хайх').fill(tag);
  await page.getByRole('option', { name: new RegExp(category) }).click();
  await places.click();
  await content.click();
  await details.fill(description);
  const images = page.getByRole('group', { name: 'Аяллын зургууд' });
  await images.locator('input[type=file]').setInputFiles(picture('terelj.png'));
  await expect(images.locator('img')).toHaveCount(1);
  await content.click();
  await expect(details).toBeHidden();
  await submit.click();
  await expect(page).toHaveURL(/\/tms\/tours\/[\w-]+\/builder$/);
  await page.reload();
  await expect(title).toHaveValue(name);
  await expect(group).toHaveValue('12');
  const [tour] = (await tms.tours.list({ search: name })).items;

  if (!tour) throw new Error('The tour was not created');
  expect(await tms.tours.images({ id: tour.id })).toHaveLength(1);
  expect(await tms.tours.get({ id: tour.id })).toMatchObject({
    name,
    durationDays: 3,
    maxGroupSize: 12,
    currency: 'MNT',
    destinations: [destination],
    category,
    description,
    pricingMode: 'per_person',
    scheduling: 'scheduled',
    market: null,
  });
});
