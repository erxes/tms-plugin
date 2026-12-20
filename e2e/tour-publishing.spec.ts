import { expect, expectAccessible, expectRefused, seeSettings, test, unique } from './fixtures.ts';
import { act, openTab } from './records.ts';

test('a member creates an on-request inbound tour and publishes it once it has what it needs', async ({
  page,
  pluginURL,
  tms,
}) => {
  const name = `Хустайн аялал ${unique()}`;

  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await page.getByRole('spinbutton', { name: 'Өдөр' }).fill('1');
  await page.getByRole('combobox', { name: 'Явагдах хэлбэр' }).click();
  await page.getByRole('option', { name: 'Захиалгаар' }).click();
  await page.getByRole('combobox', { name: 'Жуулчны урсгал' }).click();
  await page.getByRole('option', { name: 'Дотогшоо чиглэсэн' }).click();
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.tours.list({ search: name })).items)
    .toMatchObject([{ scheduling: 'on_request', market: 'inbound', status: 'draft' }]);

  const [tour] = (await tms.tours.list({ search: name })).items;

  if (!tour) throw new Error('The tour was not created');

  // The code was made from the name and length.
  expect(tour.code).toMatch(/1(-\d+)?$/);

  // The checklist names what is missing, and offers no Publish yet.
  await page.goto(`/tms/tours/${tour.id}`);

  const checklist = page.getByText('Нийтлэхийн өмнө').locator('xpath=ancestor::*[.//li][1]');

  await expect(checklist).toContainText('Тайлбар');
  await expect(checklist).toContainText('Бүх өдрийг нь бичсэн маршрут');
  await expect(checklist).toContainText('Насанд хүрэгчийн үнэ');
  await expect(checklist.getByRole('button', { name: 'Нийтлэх' })).toHaveCount(0);
  await expectAccessible(page);

  await tms.tours.update({ id: tour.id, description: 'Тахийн нутагт нэг өдөр.' });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Хустай' }] });
  await tms.itineraries.publish({ id: draft.id });
  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 18_000_000 });
  await page.reload();

  await checklist.getByRole('button', { name: 'Нийтлэх' }).click();
  await expect(page.getByText('Нийтэлсэн').first()).toBeVisible();
  await expect(page.getByText('Нийтлэхийн өмнө')).toHaveCount(0);
  expect((await tms.tours.get({ id: tour.id })).status).toBe('published');

  // An on-request tour needs no departure, and its Departures tab says so.
  await openTab(page, 'Хуваарь');
  await expect(page.getByText('Энэ аялал захиалгаар явагдана')).toBeVisible();
});

test('archiving waits for the departures, and an archived tour comes back as a draft', async ({
  page,
  tms,
  errors,
}) => {
  const code = `ARC${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Архивлах аялал ${code}`,
    durationDays: 1,
    market: 'domestic',
    currency: 'MNT',
    description: 'Нэг өдөр.',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Тэрэлж' }] });
  await tms.itineraries.publish({ id: draft.id });
  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 9_000_000 });
  await tms.tours.setStatus({ id: tour.id, status: 'published' });

  const start = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  const departure = await tms.departures.create({ tourId: tour.id, startDate: start, capacity: 8 });

  await page.goto(`/tms/tours/${tour.id}`);
  await act(page, 'Архивлах');
  await expect(
    page.getByText(
      `Аяллыг архивлахын өмнө хуваарийг дуусгах эсвэл цуцлах шаардлагатай: ${departure.code}`,
    ),
  ).toBeVisible();
  expectRefused(errors, 409);
  expect((await tms.tours.get({ id: tour.id })).status).toBe('published');

  await tms.departures.cancel({ id: departure.id, reason: 'Зам хаагдсан' });
  await page.reload();
  await act(page, 'Архивлах');
  await expect(page.getByText('Архивласан').first()).toBeVisible();

  await act(page, 'Ноорог болгож сэргээх');
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).status).toBe('draft');
  await expect(page.getByText('Нийтлэхийн өмнө')).toBeVisible();
});
