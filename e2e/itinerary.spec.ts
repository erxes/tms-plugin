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
  await expect(page.locator('summary').first()).toContainText('Хархорин · Эрдэнэ зуу хийд');
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(1)).toHaveValue('Эрдэнэ зуу хийд');
  await expect(page.getByRole('button', { name: /^Нийлүүлэгч/ }).first()).toContainText(camp.name);
  await expect(page.getByText('2-р хөтөлбөр')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a member writes a day’s English words beside its own', async ({ page, tms, errors }) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Говийн аялал ${code}`,
    durationDays: 1,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await page.getByRole('textbox', { name: /^Гарчиг/ }).fill('Хонгорын элс');

  const guidance = page
    .locator('details')
    .filter({
      has: page.locator('summary', { hasText: 'Аялагчийн мэдээлэл (заавал биш)' }),
    })
    .filter({ has: page.getByText('Аюулгүй байдал ба хүртээмж', { exact: true }) })
    .last();

  await guidance.locator(':scope > summary').click();
  await guidance.getByRole('textbox', { name: 'Уулзах газар' }).fill('Зүүн хаалга');
  await guidance.getByRole('textbox', { name: 'Авах зүйлс ба хувцас' }).fill('Ус аваарай.');

  // Closed until the day has English words.
  const english = page.getByRole('group', { name: 'Англи орчуулга' });

  await expect(english).toBeHidden();
  await page.locator('summary', { hasText: 'Англи орчуулга' }).click();
  await english.getByRole('textbox', { name: /^Гарчиг/ }).fill('Khongor dunes');
  await english.getByRole('textbox', { name: /^Байршил/ }).fill('Sevrei');
  await english.getByRole('textbox', { name: 'Уулзах газар' }).fill('East gate');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();

  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).days)
    .toMatchObject([
      {
        dayNumber: 1,
        title: 'Хонгорын элс',
        meetingPoint: 'Зүүн хаалга',
        preparation: 'Ус аваарай.',
        translations: {
          en: { title: 'Khongor dunes', location: 'Sevrei', meetingPoint: 'East gate' },
        },
      },
    ]);

  // Expand the saved day and check that its translation opens with the saved words.
  await page.reload();
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(english.getByRole('textbox', { name: /^Гарчиг/ })).toHaveValue('Khongor dunes');
  await expect(english.getByRole('textbox', { name: 'Уулзах газар' })).toHaveValue('East gate');
  await expect(english.getByRole('textbox', { name: /^Гарчиг/ })).toHaveAttribute(
    'placeholder',
    'Хонгорын элс',
  );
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
  await page.getByRole('button', { name: 'Баталгаажуулж нийтлэх' }).click();

  await expect(
    page.getByText('Маршрут 1-ээс 2 хүртэлх өдрийг хамарна: дутуу өдөр: 1, 2'),
  ).toBeVisible();
  expectRefused(errors, 409);
});
