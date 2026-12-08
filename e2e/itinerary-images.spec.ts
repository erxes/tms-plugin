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
  await expect.poll(() => tms.tours.images({ id: tour.id })).toHaveLength(2);
  await page.reload();
  await expect(photos.first()).toHaveAttribute('src', main ?? '');
  await expect(photos.first()).toHaveJSProperty('naturalWidth', 1);
});

test('a member saves a cover and separate day images, then views the published itinerary', async ({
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
  const days = page.getByRole('group', { name: 'Өдрийн хөтөлбөрийн зургууд' });

  const dayPhotos = (index: number) =>
    days.nth(index).getByRole('img', { name: /^Өдрийн хөтөлбөрийн зургууд/ });

  const titles = page.getByRole('textbox', { name: /^Гарчиг/ });

  await titles.nth(0).fill('Arrival');
  await titles.nth(1).fill('Hike');
  await cover.locator('input[type=file]').setInputFiles(picture('cover'));
  await days
    .nth(0)
    .locator('input[type=file]')
    .setInputFiles([picture('camp'), picture('river')]);
  await days.nth(1).locator('input[type=file]').setInputFiles(picture('summit'));
  await expect(dayPhotos(0)).toHaveCount(2);
  await expect(dayPhotos(1)).toHaveCount(1);
  await expect(cover.getByRole('img', { name: /^Маршрутын нүүр зураг/ })).toHaveJSProperty(
    'naturalWidth',
    1,
  );
  await days.nth(0).getByRole('button', { name: '1-р зургийг хасах' }).click();

  const river = await dayPhotos(0).getAttribute('src');
  const summit = await dayPhotos(1).getAttribute('src');

  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();
  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).coverImageId)
    .toBeTruthy();

  await page.reload();
  await tab.click();
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(dayPhotos(0)).toHaveAttribute('src', river ?? '');
  await expect(dayPhotos(1)).toHaveAttribute('src', summit ?? '');
  await page.getByRole('button', { name: 'Хувилбар нийтлэх' }).click();
  await expect(cover.getByRole('button')).toHaveCount(0);
  // The published version opens with its days folded.
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();
  await expect(days.nth(0).getByRole('button')).toHaveCount(0);
  await expect(dayPhotos(0)).toHaveJSProperty('naturalWidth', 1);
});
