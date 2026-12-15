import type { Locator, Page } from '@playwright/test';
import { expect, test, unique } from './fixtures.ts';

const picture = (name: string) => ({
  name: `${name}.png`,
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+m0uoAAAAASUVORK5CYII=',
    'base64',
  ),
});

test('a member uploads tour photos and selects the thumbnail', async ({ page, tms }) => {
  const tour = await tms.tours.create({
    name: `Altai ${unique()}`,
    durationDays: 1,
    currency: 'MNT',
  });

  await page.goto(`/tms/tours/${tour.id}`);
  const gallery = page.getByRole('group', { name: 'Аяллын зургууд', exact: true });
  await gallery.locator('input[type=file]').setInputFiles([picture('mountain'), picture('lake')]);
  const photos = gallery.getByRole('img', { name: /^Аяллын зургууд/ });

  await expect(photos).toHaveCount(2);
  const main = await photos.nth(1).getAttribute('src');

  await gallery.getByRole('button', { name: '2-р зургийг үндсэн зураг болгох' }).click();
  await page
    .locator('form')
    .filter({ has: gallery })
    .getByRole('button', { name: 'Хадгалах', exact: true })
    .click();
  // The uploads are saved already: wait for the chosen photo to come first.
  await expect
    .poll(async () => {
      const [first] = await tms.tours.images({ id: tour.id });

      return first && main?.includes(first);
    })
    .toBe(true);
  await page.reload();
  await expect(photos.first()).toHaveAttribute('src', main ?? '');
  await expect(photos.first()).toHaveJSProperty('naturalWidth', 1);
});

const replaceAndReuse = async (page: Page, dayOne: Locator, dayTwo: Locator) => {
  const replace = dayOne
    .getByRole('listitem')
    .nth(1)
    .getByRole('button', { name: 'Солих', exact: true });

  const [replacement] = await Promise.all([page.waitForEvent('filechooser'), replace.click()]);

  await replacement.setFiles(picture('ridge'));
  await expect(dayOne.locator('img').nth(1)).toHaveAttribute('alt', 'ridge.png');

  const reuse = page
    .getByRole('combobox', { name: 'Хөтөлбөрийн зургийг дахин ашиглах', exact: true })
    .nth(1);

  await reuse.selectOption({ label: 'river.png' });
  await expect(dayTwo.locator('img')).toHaveCount(2);
};

test('a member saves a cover and ordered day gallery, then views the published itinerary', async ({
  page,
  tms,
}) => {
  const tour = await tms.tours.create({
    name: `Khangai ${unique()}`,
    durationDays: 2,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await page.goto(`/tms/tours/${tour.id}`);
  const tab = page.getByRole('tab', { name: 'Маршрут' });

  await tab.click();
  const cover = page.getByRole('group', { name: 'Маршрутын нүүр зураг' });
  const dayOne = page.getByRole('list', { name: '1-р өдрийн зургууд' });
  const dayTwo = page.getByRole('list', { name: '2-р өдрийн зургууд' });
  const titles = page.getByRole('textbox', { name: 'Гарчиг', exact: true });

  await titles.nth(0).fill('Arrival');
  await titles.nth(1).fill('Hike');
  await cover.locator('input[type=file]').setInputFiles(picture('cover'));
  const add = page.getByRole('button', { name: 'Зураг нэмэх', exact: true });
  const [first] = await Promise.all([page.waitForEvent('filechooser'), add.nth(0).click()]);

  await first.setFiles([picture('camp'), picture('river')]);
  await expect(dayOne.locator('img')).toHaveCount(2);

  const [second] = await Promise.all([page.waitForEvent('filechooser'), add.nth(1).click()]);

  await second.setFiles(picture('summit'));
  await expect(dayTwo.locator('img')).toHaveCount(1);
  await page.getByRole('button', { name: 'river.png-г өмнө нь шилжүүлэх' }).click();
  await expect(dayOne.locator('img').first()).toHaveAttribute('alt', 'river.png');
  await replaceAndReuse(page, dayOne, dayTwo);

  const river = await dayOne.locator('img').first().getAttribute('src');
  const summit = await dayTwo.locator('img').first().getAttribute('src');

  expect(await tms.dayMedia.list({ itineraryId: draft.id })).toEqual([]);
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();
  await expect.poll(async () => (await tms.itineraries.get({ id: draft.id })).pictureCount).toBe(4);
  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).coverImageId)
    .toBeTruthy();

  const saved = await tms.itineraries.get({ id: draft.id });

  expect(saved.pictures.map((row) => row.name)).toEqual([
    'river.png',
    'ridge.png',
    'summit.png',
    'river.png',
  ]);
  expect(saved.pictures[0]?.fileId).toBe(saved.pictures[3]?.fileId);

  await page.reload();
  await tab.click();
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(dayOne.locator('img').first()).toHaveAttribute('src', river ?? '');
  await expect(dayTwo.locator('img').first()).toHaveAttribute('src', summit ?? '');

  const publish = page.getByRole('button', { name: 'Хувилбар нийтлэх' });

  await dayOne.getByRole('button', { name: 'Хасах', exact: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Хасах', exact: true }).click();
  await expect(publish).toBeDisabled();
  await expect(dayOne.locator('img')).toHaveCount(1);
  await page
    .locator('form')
    .filter({ has: cover })
    .getByRole('button', { name: 'Цуцлах', exact: true })
    .click();
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(dayOne.locator('img')).toHaveCount(2);

  await publish.click();
  await page.getByRole('button', { name: 'Баталгаажуулж нийтлэх' }).click();
  // A published version reads as the traveller sees it: no fields, no buttons on its photos.
  await expect(cover).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Нүүр зураг' })).toHaveJSProperty('naturalWidth', 1);
  await expect(dayOne.getByRole('button')).toHaveCount(0);
  await expect(dayOne.locator('img')).toHaveCount(2);
  await expect(dayOne.locator('img').first()).toHaveJSProperty('naturalWidth', 1);
});
