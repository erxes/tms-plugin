import { expect, test, unique } from './fixtures.ts';
import { itineraryEditor } from './itineraryEditor.ts';
import { act } from './records.ts';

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
  await act(page, 'Засах');
  await page.getByRole('button', { name: /Тайлбар ба зургууд/ }).click();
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

test('a member saves a cover and ordered day gallery, then views the finished itinerary', async ({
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
  await page.getByRole('tab', { name: 'Маршрут' }).click();

  const editor = itineraryEditor(page);
  const cover = page.getByRole('group', { name: 'Маршрутын нүүр зураг' });
  const dayOne = page.getByRole('list', { name: '1-р өдрийн зургууд' });
  const dayTwo = page.getByRole('list', { name: '2-р өдрийн зургууд' });

  const add = (n: number) => editor.day(n).getByRole('button', { name: /^Зураг нэмэх/ });

  // Day 1: two pictures, reordered, one replaced.
  await editor.titles(1).fill('Arrival');
  const [first] = await Promise.all([page.waitForEvent('filechooser'), add(1).click()]);

  await first.setFiles([picture('camp'), picture('river')]);
  await expect(dayOne.locator('img')).toHaveCount(2);
  await page.getByRole('button', { name: 'river.png-г өмнө нь шилжүүлэх' }).click();
  await expect(dayOne.locator('img').first()).toHaveAttribute('alt', 'river.png');

  const [replacement] = await Promise.all([
    page.waitForEvent('filechooser'),
    dayOne.getByRole('listitem').nth(1).getByRole('button', { name: 'Солих', exact: true }).click(),
  ]);

  await replacement.setFiles(picture('ridge'));
  await expect(dayOne.locator('img').nth(1)).toHaveAttribute('alt', 'ridge.png');

  // Day 2: its own picture, and one of day 1's again.
  await editor.show(2);
  await editor.titles(2).fill('Hike');
  const [second] = await Promise.all([page.waitForEvent('filechooser'), add(2).click()]);

  await second.setFiles(picture('summit'));
  await expect(dayTwo.locator('img')).toHaveCount(1);
  await editor
    .day(2)
    .getByRole('combobox', { name: 'Хөтөлбөрийн зургийг дахин ашиглах', exact: true })
    .selectOption({ label: 'river.png' });
  await expect(dayTwo.locator('img')).toHaveCount(2);

  const summit = await dayTwo.locator('img').first().getAttribute('src');

  await editor.show(1);
  const river = await dayOne.locator('img').first().getAttribute('src');

  // The cover sits with the notes, on the rail's last row.
  await page.getByRole('button', { name: 'Нүүр зураг ба тэмдэглэл' }).click();
  await cover.locator('input[type=file]').setInputFiles(picture('cover'));

  expect(await tms.dayMedia.list({ itineraryId: draft.id })).toEqual([]);
  await editor.save.click();
  await expect.poll(async () => (await tms.itineraries.get({ id: draft.id })).pictureCount).toBe(4);

  const saved = await tms.itineraries.get({ id: draft.id });

  expect(saved.coverImageId).toBeTruthy();
  expect(saved.pictures.map((row) => row.name)).toEqual([
    'river.png',
    'ridge.png',
    'summit.png',
    'river.png',
  ]);
  expect(saved.pictures[0]?.fileId).toBe(saved.pictures[3]?.fileId);

  // Both days are written, so the save finished it: it reads as the traveller sees it, with no
  // fields and no buttons on its photos.
  await expect(editor.edit).toBeVisible();
  await expect(cover).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Нүүр зураг' })).toHaveJSProperty('naturalWidth', 1);
  await expect(dayOne.getByRole('button')).toHaveCount(0);
  await expect(dayOne.locator('img')).toHaveCount(2);
  await expect(dayOne.locator('img').first()).toHaveAttribute('src', river ?? '');
  await expect(dayTwo.locator('img').first()).toHaveAttribute('src', summit ?? '');
  await expect(dayOne.locator('img').first()).toHaveJSProperty('naturalWidth', 1);

  // An edit that is cancelled leaves the itinerary and its photos as they were.
  await editor.edit.click();
  await dayOne.getByRole('button', { name: 'Хасах', exact: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Хасах', exact: true }).click();
  await expect(dayOne.locator('img')).toHaveCount(1);
  await page
    .getByRole('tabpanel', { name: 'Маршрут' })
    .getByRole('button', { name: 'Цуцлах', exact: true })
    .click();
  await expect(editor.edit).toBeVisible();
  await expect(dayOne.locator('img')).toHaveCount(2);
  expect((await tms.itineraries.list({ tourId: tour.id })).map((row) => row.status)).toEqual([
    'published',
  ]);
});
