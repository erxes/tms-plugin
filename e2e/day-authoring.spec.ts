import type { Page } from '@playwright/test';
import type { Client } from '@tms/api';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { itineraryEditor } from './itineraryEditor.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const names = (mn: boolean) => ({
  day: (n: number) => (mn ? `${n}-р өдөр` : `Day ${n}`),
  title: mn ? 'Гарчиг' : 'Title',
  actions: (n: number) => (mn ? `${n}-р өдрийн үйлдлүүд` : `Day ${n} actions`),
  duplicate: mn ? 'Өдрийг хувилах' : 'Duplicate day',
  down: mn ? 'Доош зөөх' : 'Move down',
  insert: mn ? 'Араас нь өдөр нэмэх' : 'Insert day after',
  remove: mn ? 'Өдрийг устгах' : 'Delete day',
  confirmDelete: mn ? 'Өдрийг устгах' : 'Delete day',
  addPhotos: mn ? 'Зураг нэмэх' : 'Add pictures',
  caption: mn ? 'Тайлбар ба зургийн эх сурвалж' : 'Caption and credits',
  alt: mn ? 'Орлуулах текст' : 'Alt text',
  earlier: mn ? 'lake.png-г өмнө нь шилжүүлэх' : 'Move lake.png earlier',
  breakfast: mn ? 'Өглөөний цай' : 'Breakfast',
  unwritten: mn ? 'Гарчиг оруулна уу' : 'Add a title',
  dirty: mn ? 'Хадгалаагүй өөрчлөлт' : 'Unsaved changes',
});

const editor = (page: Page, mn: boolean) => {
  const copy = names(mn);
  const parts = itineraryEditor(page, mn);
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  /** A day's first title, on the page once `show` has picked the day. */
  const title = (number: number) => parts.titles(number).first();

  /** Shows a day and gives its first title. */
  const titleOf = async (number: number) => {
    await parts.show(number);

    return title(number);
  };

  return { ...parts, copy, button, title, titleOf };
};

type Editor = ReturnType<typeof editor>;

const upload = async (page: Page, view: Editor) => {
  const camp = await view.show(2);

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
  const { button, copy, title, titleOf } = view;

  // The shown day's changes sit behind the "…" on its header.
  const act = async (day: number, action: string) => {
    await view.show(day);
    await button(copy.actions(day)).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    // The closing menu keeps its items until it has animated out.
    await page.getByRole('menu').waitFor({ state: 'hidden' });
  };

  await act(2, copy.duplicate);
  await act(3, copy.down);
  await act(4, copy.down);
  await expect(title(5)).toHaveValue('Camp before saved');
  await expect(await titleOf(2)).toHaveValue('Camp before saved');

  // The inserted day shows at once, and the rail says it is not written.
  await act(3, copy.insert);
  await expect(title(4)).toBeVisible();
  await expect(title(4)).toHaveValue('');
  await expect(view.row(4)).toContainText(copy.unwritten);
  await title(4).fill('Inserted river crossing');
  await act(8, copy.remove);
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: copy.confirmDelete, exact: true })
    .click();

  await expect(await titleOf(6)).toHaveValue('Camp before saved');
  await expect(await titleOf(8)).toHaveValue('Plan 7');
  await expect(page.getByText(copy.dirty, { exact: true })).toBeVisible();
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
    meals: ['breakfast'],
  });
  expect(saved.pictures.map(({ dayNumber, altMn }) => [dayNumber, altMn])).toEqual([
    [2, 'Lake'],
    [2, 'Camp'],
    [6, 'Lake'],
    [6, 'Camp'],
  ]);
  expect(saved.pictures[0]?.fileId).toBe(saved.pictures[2]?.fileId);
};

test('authors a seven-day tour, carries pending entries and photos through the new order, and finishes it', async ({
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

  for (let day = 1; day <= 7; day += 1) {
    await view.show(day);
    await view.title(day).fill(`Plan ${day}`);
  }

  const camp = await view.show(2);

  await view.title(2).fill('Camp before saved');
  await camp.getByRole('button', { name: mn ? /Байр, хоол/ : /Stay, meals/ }).click();
  await camp
    .getByRole('textbox', { name: mn ? 'Байр' : 'Stay', exact: true })
    .first()
    .fill('Ger camp');
  await camp.getByRole('button', { name: view.copy.breakfast, exact: true }).click();
  await upload(page, view);
  await arrange(page, view);
  expect(await tms.dayMedia.list({ itineraryId: draft.id })).toEqual([]);
  expect((await tms.itineraries.get({ id: draft.id })).days).toEqual([]);
  await page.screenshot({ path: info.outputPath('pending-day-order.png') });

  // Eight days on a seven-day tour: the save keeps them, and the itinerary is not finished yet.
  await view.save.click();
  await expect.poll(async () => (await tms.itineraries.get({ id: draft.id })).days.length).toBe(8);
  await expect(page.getByText(view.copy.dirty, { exact: true })).toBeHidden();
  await checkSavedPlan(tms, draft.id);
  expect((await tms.itineraries.get({ id: draft.id })).status).toBe('draft');

  await tms.tours.update({ id: tour.id, durationDays: 8 });
  await page.reload();
  await expect(await view.titleOf(6)).toHaveValue('Camp before saved');
  await expect(view.day(6).getByRole('textbox', { name: view.copy.caption }).first()).toHaveValue(
    'Photo by synthetic fixture author · CC0 · cropped',
  );
  await expectAccessible(page);

  const overflow = await page
    .locator('main main')
    .evaluate((main) => main.scrollWidth - main.clientWidth);

  expect(overflow).toBeLessThanOrEqual(1);

  // Now every day of the tour is written: the next save finishes it.
  await view.save.click();
  await expect(view.edit).toBeVisible();
  await expect(page.getByText('Inserted river crossing')).toBeVisible();
  await page.screenshot({ path: info.outputPath('day-authoring-finished.png') });
  expect((await tms.itineraries.get({ id: draft.id })).status).toBe('published');
});
