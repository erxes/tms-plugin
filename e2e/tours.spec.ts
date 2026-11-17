import { expect, expectRefused, test, unique } from './fixtures.ts';
import { act, openTab } from './records.ts';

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

test('a member prices a tour, publishes it, duplicates it and archives it', async ({
  page,
  tms,
  errors,
}) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Тэрэлжийн аялал ${code}`,
    durationDays: 1,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Тэрэлж' }] });
  await tms.itineraries.publish({ id: draft.id });
  await page.goto(`/tms/tours/${tour.id}`);

  await openTab(page, 'Үнэ');
  await expect(page.getByText('Үнэ алга')).toBeVisible();
  await page.getByRole('button', { name: 'Шинэ үнэ' }).click();
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('250000');
  await page.getByRole('button', { name: 'Үнэ нэмэх' }).click();
  await expect
    .poll(async () => tms.prices.list({ tourId: tour.id }))
    .toMatchObject([{ passengerType: 'adult', amount: 25_000_000 }]);

  // Without a description the tour can't be published, and the member is told why.
  await act(page, 'Нийтлэх');
  await expect(page.getByText('Нийтлэхийн тулд аялалд дутуу: тайлбар')).toBeVisible();
  expectRefused(errors, 409);

  // The description is written in place.
  await page.getByRole('button', { name: /^Тайлбар/ }).click();
  await page.keyboard.type('Тэрэлжийн байгалийн цогцолборт газраар нэг өдөр.');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await tms.tours.get({ id: tour.id })).description)
    .toBe('Тэрэлжийн байгалийн цогцолборт газраар нэг өдөр.');

  await act(page, 'Нийтлэх');
  await expect(page.getByText('Нийтэлсэн').first()).toBeVisible();

  await act(page, 'Хуулбарлах');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(`${tour.name} (хуулбар)`);
  await page.getByRole('button', { name: 'Хуулбарлах' }).click();
  await expect
    .poll(async () => (await tms.tours.list({ search: `${tour.name} (хуулбар)` })).items)
    .toMatchObject([{ status: 'draft', currency: 'MNT' }]);

  await page.goto(`/tms/tours/${tour.id}`);
  await act(page, 'Архивлах');
  await expect(page.getByText('Архивласан').first()).toBeVisible();
  expect((await tms.tours.get({ id: tour.id })).status).toBe('archived');
});

test('what a member types in a new tour stays when the settings arrive late', async ({
  page,
  tms,
}) => {
  const name = `Хөвсгөлийн аялал ${unique()}`;

  await tms.settings.update({ defaultCurrency: 'MNT' });
  // The organisation's currency answers only after the member has typed.
  await page.route('**/api/rpc/settings/get**', async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, 3000);
    });
    await route.continue();
  });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);

  // The currency fills in from the settings, and the name stays.
  await expect(page.getByRole('button', { name: /^Валют/ })).toContainText('MNT');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(name);
});
