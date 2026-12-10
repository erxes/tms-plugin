import type { Page } from '@playwright/test';
import type { Client } from '@tms/api';
import { expect, expectAccessible, test, unique } from './fixtures.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const names = (mn: boolean) => ({
  day: (n: number) => (mn ? `${n}-р өдөр` : `Day ${n}`),
  title: mn ? 'Гарчиг' : 'Title',
  duplicate: mn ? '2-р өдрийг хувилах' : 'Duplicate day 2',
  move: mn ? '3-р өдрийг шилжүүлэх' : 'Move day 3',
  insert: mn ? '3-р өдрийн араас өдөр оруулах' : 'Insert day after day 3',
  remove: mn ? '8-р өдрийг устгах' : 'Delete day 8',
  confirmDelete: mn ? 'Өдрийг устгах' : 'Delete day',
  addPhotos: mn ? 'Зураг нэмэх' : 'Add pictures',
  caption: mn ? 'Тайлбар ба зургийн эх сурвалж' : 'Caption and credits',
  alt: mn ? 'Орлуулах текст' : 'Alt text',
  earlier: mn ? 'lake.png-г өмнө нь шилжүүлэх' : 'Move lake.png earlier',
  save: mn ? 'Өдрүүдийг хадгалах' : 'Save days',
  publish: mn ? 'Хувилбар нийтлэх' : 'Publish version',
  confirm: mn ? 'Баталгаажуулж нийтлэх' : 'Confirm publication',
  expand: mn ? 'Бүх өдрийг дэлгэх' : 'Expand all days',
  dirty: mn ? 'Хадгалаагүй өөрчлөлт' : 'Unsaved changes',
  translation: mn ? 'Англи орчуулга' : 'English translation',
});

const editor = (page: Page, mn: boolean) => {
  const copy = names(mn);
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  const day = (number: number) =>
    page.locator('details').filter({
      has: page.locator('summary').getByText(copy.day(number), { exact: true }),
    });

  const title = (number: number) =>
    day(number).getByRole('textbox', { name: copy.title, exact: true }).first();

  return { copy, button, day, title };
};

type Editor = ReturnType<typeof editor>;

const upload = async (page: Page, view: Editor) => {
  const camp = view.day(2);

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    camp.getByRole('button', { name: view.copy.addPhotos, exact: true }).click(),
  ]);

  await chooser.setFiles(
    ['camp.png', 'lake.png'].map((name) => ({ name, mimeType: 'image/png', buffer: png })),
  );
  const photos = camp.getByRole('listitem').filter({ has: page.locator('img') });

  await expect(photos).toHaveCount(2);
  await photos.first().locator('img').scrollIntoViewIfNeeded();
  await expect(photos.first().locator('img')).toHaveJSProperty('naturalWidth', 1);
  await photos
    .nth(0)
    .getByRole('textbox', { name: view.copy.alt })
    .first()
    .pressSequentially('Camp');
  await photos.nth(1).getByRole('textbox', { name: view.copy.alt }).first().fill('Lake');
  await photos
    .nth(1)
    .getByRole('textbox', { name: view.copy.caption })
    .first()
    .fill('Photo by synthetic fixture author · CC0 · cropped');
  await camp.getByRole('button', { name: view.copy.earlier, exact: true }).click();
  await expect(photos.nth(0).getByRole('textbox', { name: view.copy.alt }).first()).toHaveValue(
    'Lake',
  );
};

const arrange = async (page: Page, view: Editor) => {
  const { button, copy, title } = view;

  await button(copy.duplicate).press('Enter');
  await page.getByRole('combobox', { name: copy.move, exact: true }).selectOption('4');
  await expect(title(5)).toHaveValue('Camp before saved');
  await expect(title(2)).toHaveValue('Camp before saved');

  await button(copy.insert).click();
  await expect(title(4)).toHaveValue('');
  await button(copy.save).click();
  await expect(title(2)).toHaveValue('Camp before saved');
  await expect(button(copy.publish)).toBeDisabled();
  await title(4).fill('Inserted river crossing');
  await button(copy.remove).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: copy.confirmDelete, exact: true })
    .click();

  await expect(title(6)).toHaveValue('Camp before saved');
  await expect(title(8)).toHaveValue('Plan 7');
  await expect(page.getByText(copy.dirty, { exact: true })).toBeVisible();
  await expect(button(copy.publish)).toBeDisabled();
};

const tourDraft = async (tms: Client) => {
  const tour = await tms.tours.create({
    name: `Seven-day itinerary with photos ${unique()}`,
    durationDays: 7,
    currency: 'MNT',
    description: 'Synthetic itinerary fixture',
    market: 'domestic',
    scheduling: 'on_request',
    pricingMode: 'on_request',
    contentLanguage: 'mn',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  return { tour, draft };
};

const checkSavedPlan = async (tms: Client, id: string) => {
  const saved = await tms.itineraries.get({ id });

  expect(saved.days.map(({ dayNumber, title }) => [dayNumber, title])).toEqual([
    [1, 'Plan 1'],
    [2, 'Camp before saved'],
    [3, 'Plan 3'],
    [4, 'Inserted river crossing'],
    [5, 'Plan 4'],
    [6, 'Camp before saved'],
    [7, 'Plan 5'],
    [8, 'Plan 7'],
  ]);
  expect(saved.days[5]).toMatchObject({
    accommodation: 'Ger camp',
    meals: ['Breakfast'],
    translations: { en: { title: 'Translated camp' } },
  });
  expect(saved.pictures.map(({ dayNumber, altMn }) => [dayNumber, altMn])).toEqual([
    [2, 'Lake'],
    [2, 'Camp'],
    [6, 'Lake'],
    [6, 'Camp'],
  ]);
  expect(saved.pictures[0]?.fileId).toBe(saved.pictures[2]?.fileId);
};

test('authors a seven-day tour, carries pending entries and photos through the new order, and reviews publication', async ({
  page,
  tms,
}, info) => {
  test.setTimeout(90_000);
  const mn = info.project.name === 'dark';
  const view = editor(page, mn);

  if (mn) await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    (language) => localStorage.setItem('erxes:ui:language', JSON.stringify(language)),
    mn ? 'mn' : 'en',
  );

  const { tour, draft } = await tourDraft(tms);
  const url = `/tms/tours/${tour.id}/builder?step=itinerary`;

  await page.goto(url);

  for (let day = 1; day <= 7; day += 1) await view.title(day).fill(`Plan ${day}`);

  await view.title(2).fill('Camp before saved');
  await view
    .day(2)
    .getByRole('textbox', { name: mn ? 'Байр' : 'Stay', exact: true })
    .first()
    .fill('Ger camp');
  await view
    .day(2)
    .getByRole('textbox', { name: mn ? 'Хоол' : 'Meals', exact: true })
    .fill('Breakfast');
  await view.day(2).locator('summary').getByText(view.copy.translation, { exact: true }).click();
  await view
    .day(2)
    .getByRole('group', { name: view.copy.translation, exact: true })
    .getByRole('textbox', { name: view.copy.title, exact: true })
    .fill('Translated camp');
  await upload(page, view);
  await arrange(page, view);
  expect(await tms.dayMedia.list({ itineraryId: draft.id })).toEqual([]);
  expect((await tms.itineraries.get({ id: draft.id })).days).toEqual([]);
  await page.screenshot({ path: info.outputPath('pending-day-order.png') });
  await view.button(view.copy.save).click();
  await expect(view.button(view.copy.expand)).toBeVisible();

  await checkSavedPlan(tms, draft.id);

  await tms.tours.update({ id: tour.id, durationDays: 8 });
  await page.reload();
  await view.button(view.copy.expand).click();
  await expect(view.title(6)).toHaveValue('Camp before saved');
  await expect(view.day(6).getByRole('textbox', { name: view.copy.caption }).first()).toHaveValue(
    'Photo by synthetic fixture author · CC0 · cropped',
  );
  await expectAccessible(page);

  const overflow = await page
    .locator('main main')
    .evaluate((main) => main.scrollWidth - main.clientWidth);

  expect(overflow).toBeLessThanOrEqual(1);
  await view.button(view.copy.publish).click();
  await expect(page.getByRole('alertdialog')).toContainText('Inserted river crossing');
  await page.screenshot({ path: info.outputPath('day-authoring-publication.png') });
  await view.button(view.copy.confirm).press('Enter');
  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).status)
    .toBe('published');
});
