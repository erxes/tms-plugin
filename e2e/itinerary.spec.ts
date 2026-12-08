import { expect, expectAccessible, expectRefused, test, unique } from './fixtures.ts';

test('a member plans two entries on one day, books a supplier and drops an entry', async ({
  page,
  tms,
  errors,
}) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Хангайн аялал ${code}`,
    durationDays: 2,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });
  const camp = await tms.suppliers.create({ name: `Орхон бааз ${code}` });

  await tms.suppliers.setStatus({ id: camp.id, status: 'approved' });

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Маршрут' }).click();

  const titles = page.getByRole('textbox', { name: /^Гарчиг/ });
  const add = page.getByRole('button', { name: 'Хөтөлбөр нэмэх' });

  // Each day starts with one empty entry.
  await expect(titles).toHaveCount(2);
  await add.first().click();
  await add.last().click();
  await expect(titles).toHaveCount(4);
  await page.getByRole('button', { name: '2-р өдрийн 2-р хөтөлбөрийг хасах' }).click();
  await expect(titles).toHaveCount(3);

  await titles.nth(0).fill('Хархорин');
  await titles.nth(1).fill('Эрдэнэ зуу хийд');
  await titles.nth(2).fill('Орхоны хүрхрээ');
  await page
    .getByRole('button', { name: /^Нийлүүлэгч/ })
    .first()
    .click();
  await page.getByPlaceholder('Хайх').fill(code);
  await page.getByRole('option', { name: camp.name }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();

  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).days)
    .toMatchObject([
      { dayNumber: 1, title: 'Хархорин', supplierId: camp.id },
      { dayNumber: 1, title: 'Эрдэнэ зуу хийд', supplierId: null },
      { dayNumber: 2, title: 'Орхоны хүрхрээ' },
    ]);
  // The saved entries come back in the editor, in order.
  await page.reload();
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  // Saved days come back folded to their titles.
  await expect(titles).toHaveCount(0);
  await expect(page.locator('summary').first()).toContainText(
    'Хархорин · Эрдэнэ зуу хийд',
  );
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(1)).toHaveValue('Эрдэнэ зуу хийд');
  await expect(page.getByRole('button', { name: /^Нийлүүлэгч/ }).first()).toContainText(camp.name);
  await expect(page.getByText('2-р хөтөлбөр')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a refused publish says why in Mongolian', async ({ page, tms, errors }) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Хөвсгөлийн аялал ${code}`,
    durationDays: 2,
    currency: 'MNT',
  });

  await tms.itineraries.createDraft({ tourId: tour.id });
  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await page.getByRole('button', { name: 'Хувилбар нийтлэх' }).click();

  await expect(
    page.getByText('Маршрут 1-ээс 2 хүртэлх өдрийг хамарна: дутуу өдөр: 1, 2'),
  ).toBeVisible();
  expectRefused(errors, 409);
});
