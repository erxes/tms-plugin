import type { Page } from '@playwright/test';
import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';

/** Picks an option in a new record's form select. */
const choose = async (page: Page, field: string, option: string) => {
  await page.getByRole('combobox', { name: field }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

test('a member prices a tour per group, with one price for the whole group', async ({
  page,
  pluginURL,
  tms,
}) => {
  const name = `Бүлгийн аялал ${unique()}`;

  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await choose(page, 'Үнийн хэлбэр', 'Бүлэгт');
  await choose(page, 'Жуулчны урсгал', 'Дотоодын');
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.tours.list({ search: name })).items)
    .toMatchObject([{ pricingMode: 'per_group', scheduling: 'scheduled', market: 'domestic' }]);

  const [tour] = (await tms.tours.list({ search: name })).items;

  if (!tour) throw new Error('The tour was not created');

  await page.goto(`/tms/tours/${tour.id}`);
  await expect(page.getByText('Нийтлэхийн өмнө')).toBeVisible();
  await expect(page.getByText('Бүлгийн үнэ')).toBeVisible();

  // A group price has no passenger type: one price covers everyone.
  await openTab(page, 'Үнэ');
  await page.getByRole('button', { name: 'Шинэ үнэ' }).click();
  await expect(page.getByRole('combobox', { name: 'Аялагч' })).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'Бүлгийн үнэ' }).fill('2500000');
  await page.getByRole('button', { name: 'Үнэ нэмэх' }).click();

  await expect
    .poll(async () => tms.prices.list({ tourId: tour.id }))
    .toMatchObject([{ passengerType: 'adult', amount: 250_000_000 }]);
  await expect(page.getByRole('button', { name: 'Бүлэг', exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('a tour priced on request has no price list and publishes without one', async ({
  page,
  tms,
}) => {
  const code = `REQ${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Захиалгат аялал ${code}`,
    durationDays: 1,
    currency: 'MNT',
    market: 'inbound',
    pricingMode: 'on_request',
    description: 'Үнийг хүсэлтээр тохирно.',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Хустай' }] });
  await tms.itineraries.publish({ id: draft.id });

  await page.goto(`/tms/tours/${tour.id}`);
  await expect(page.getByText('Үнийн жагсаалтгүй: захиалгаар үнэлнэ')).toBeVisible();

  await openTab(page, 'Үнэ');
  await expect(page.getByText('Захиалгаар үнэлнэ: хүсэлт бүрт тусдаа үнийн санал')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Шинэ үнэ' })).toHaveCount(0);

  await page
    .getByText('Нийтлэхийн өмнө')
    .locator('xpath=ancestor::*[.//li][1]')
    .getByRole('button', { name: 'Нийтлэх' })
    .click();
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).status).toBe('published');
  await expectAccessible(page);
});
