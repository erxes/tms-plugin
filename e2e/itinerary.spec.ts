import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { itineraryEditor } from './itineraryEditor.ts';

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

  const editor = itineraryEditor(page);
  const add = (n: number) => editor.day(n).getByRole('button', { name: 'Зогсоол нэмэх' });

  // Day 1 shows first, with one empty entry.
  await expect(editor.titles(1)).toHaveCount(1);
  await add(1).click();
  // The new stop takes the cursor; typing before it does would land there.
  await expect(editor.titles(1).nth(1)).toBeFocused();
  await editor.titles(1).nth(0).fill('Хархорин');
  await editor.titles(1).nth(1).fill('Эрдэнэ зуу хийд');

  const staff = editor
    .day(1)
    .getByRole('button', { name: /Нийлүүлэгч, дотоод/ })
    .first();

  const supplier = editor
    .day(1)
    .getByRole('button', { name: /^Нийлүүлэгч / })
    .first();

  await staff.click();
  await supplier.click();
  await page.getByPlaceholder('Хайх').fill(code);
  await page.getByRole('option', { name: camp.name }).click();

  await editor.day(1).getByRole('button', { name: 'Дараагийн өдөр' }).click();
  await add(2).click();
  await expect(editor.titles(2)).toHaveCount(2);
  await page.getByRole('button', { name: '2-р өдрийн 2-р хөтөлбөрийг хасах' }).click();
  await editor.titles(2).fill('Орхоны хүрхрээ');
  // The rail names each day by what is typed.
  await expect(editor.row(1)).toContainText('Хархорин · Эрдэнэ зуу хийд');
  await expectAccessible(page);
  await editor.save.click();

  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).days)
    .toMatchObject([
      { dayNumber: 1, title: 'Хархорин', supplierId: camp.id },
      { dayNumber: 1, title: 'Эрдэнэ зуу хийд', supplierId: null },
      { dayNumber: 2, title: 'Орхоны хүрхрээ' },
    ]);
  // Every day is written, so the save finished the itinerary: it reads as travellers see it.
  await expect(editor.edit).toBeVisible();
  await expect(page.getByText('Эрдэнэ зуу хийд')).toBeVisible();
  // Editing it brings the saved entries back, in order.
  await page.reload();
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await editor.edit.click();
  await expect(editor.row(1)).toContainText('Хархорин · Эрдэнэ зуу хийд');
  await expect(editor.titles(1)).toHaveCount(2);
  await expect(editor.titles(1).nth(1)).toHaveValue('Эрдэнэ зуу хийд');
  await staff.click();
  await expect(supplier).toContainText(camp.name);
  await expect(editor.day(1).getByText('2-р зогсоол')).toBeVisible();
  // Leaving the edit untouched keeps the itinerary as it was.
  await page
    .getByRole('tabpanel', { name: 'Маршрут' })
    .getByRole('button', { name: 'Цуцлах', exact: true })
    .click();
  await expect(editor.edit).toBeVisible();
  expect((await tms.itineraries.list({ tourId: tour.id })).map((row) => row.status)).toEqual([
    'published',
  ]);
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

  await tms.itineraries.saveDays({
    id: draft.id,
    days: [
      {
        dayNumber: 1,
        title: 'Хонгорын элс',
        location: 'Сэврэй',
        meetingPoint: 'Зүүн хаалга',
        preparation: 'Ус аваарай.',
      },
    ],
  });

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Орчуулга' }).click();

  // The draft's days, each word beside its own, in the Translations tab.
  const days = page.locator('form').filter({ hasText: '1-р өдөр · Хонгорын элс' });

  await expect(page.getByText('4-с 0 нь орчуулагдсан')).toBeVisible();
  await days.getByRole('textbox', { name: /^Гарчиг/ }).fill('Khongor dunes');
  await days.getByRole('textbox', { name: /^Байршил/ }).fill('Sevrei');
  await days.getByRole('textbox', { name: /^Уулзах газар/ }).fill('East gate');
  await expectAccessible(page);
  await days.getByRole('button', { name: 'Хадгалах' }).click();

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

  // One day, written: the save finishes the itinerary, so its words read back until edited again.
  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).status)
    .toBe('published');
  await page.reload();
  await page.getByRole('tab', { name: 'Орчуулга' }).click();
  await expect(page.getByRole('textbox', { name: /^Гарчиг/ })).toHaveValue('Khongor dunes');
  await expect(page.getByRole('textbox', { name: /^Гарчиг/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Өдрүүдийг орчуулах' })).toBeVisible();
  await expect(page.getByText('4-с 3 нь орчуулагдсан')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a member saves part of an itinerary and finishes it later', async ({ page, tms, errors }) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Хөвсгөлийн аялал ${code}`,
    durationDays: 2,
    currency: 'MNT',
  });

  const editor = itineraryEditor(page);

  const versions = async () =>
    (await tms.itineraries.list({ tourId: tour.id })).map((row) => row.status);

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await page.getByRole('button', { name: 'Маршрут эхлүүлэх' }).click();
  await editor.titles(1).fill('Хатгал');
  await editor.day(1).getByRole('button', { name: 'Өдрийн хоол' }).click();
  await editor.save.click();

  // Day 2 can wait: the save keeps day 1 and says what is left.
  await expect(page.getByText(/^Бичээгүй өдөр: 2\./)).toBeVisible();
  await expect(editor.rail.getByRole('listitem')).toHaveCount(2);
  expect(await versions()).toEqual(['draft']);

  await editor.show(2);
  await editor.titles(2).fill('Хөвсгөл нуур');
  await editor.save.click();
  await expect(editor.edit).toBeVisible();
  expect(await versions()).toEqual(['published']);

  const [version] = await tms.itineraries.list({ tourId: tour.id });

  expect((await tms.itineraries.get({ id: version?.id ?? '' })).days).toMatchObject([
    { dayNumber: 1, title: 'Хатгал', meals: ['lunch'] },
    { dayNumber: 2, title: 'Хөвсгөл нуур', meals: [] },
  ]);
  // The itinerary speaks of no drafts or versions.
  await expect(
    page.getByRole('tabpanel', { name: 'Маршрут' }).getByText(/Ноорог|Хувилбар/),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});
