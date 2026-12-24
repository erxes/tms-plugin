import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { languageSelect, pickLanguage } from './records.ts';

test('basic translations survive reload and leave the original and translated description intact', async ({
  page,
  tms,
}) => {
  const tour = await tms.tours.create({
    name: `Говь ${unique()}`,
    difficulty: 'Хялбар',
    contentLanguage: 'mn',
    durationDays: 3,
    currency: 'MNT',
  });

  const tourId = tour.id;
  const summary = 'Dunes and canyons';
  await tms.tourContent.saveTranslation({ tourId, language: 'en', summary });

  await page.goto(`/tms/tours/${tourId}/builder`);
  const name = page.getByRole('textbox', { name: 'Нэр (EN)', exact: true });
  const difficulty = page.getByRole('textbox', { name: 'Хүндрэл (EN)', exact: true });
  const save = page.getByRole('button', { name: 'Англи орчуулга хадгалах' });
  await pickLanguage(page, 'Англи');
  await expect(name).toHaveAttribute('placeholder', tour.name);
  await expect(difficulty).toHaveAttribute('placeholder', tour.difficulty);
  await expect(page.getByRole('textbox', { name: 'Код', exact: true })).toHaveCount(0);
  await name.fill('Gobi tour');
  await pickLanguage(page, 'Монгол');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(name).toHaveValue('Gobi tour');
  await difficulty.fill('Easy');
  await save.click();
  await expect(page.getByText('Орчуулга хадгалагдлаа', { exact: true })).toBeVisible();
  await languageSelect(page).click();
  await expect(page.getByRole('option', { name: /^Англи/ })).toContainText('Орчуулсан');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await tms.tourContent.listTranslations({ tourId }))[0])
    .toMatchObject({ name: 'Gobi tour', difficulty: 'Easy', summary });
  await page.reload();
  await expect(name).toHaveValue('Gobi tour');
  await expect(difficulty).toHaveValue('Easy');
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(save).toBeInViewport();
  await expect(name).toHaveValue('Gobi tour');
  await pickLanguage(page, 'Монгол');
  await expect(page.getByRole('textbox', { name: 'Нэр', exact: true })).toHaveValue(tour.name);
  await expect(page.getByRole('textbox', { name: 'Хүндрэл', exact: true })).toHaveValue(
    tour.difficulty,
  );
  await page.setViewportSize({ width: 1280, height: 800 });

  await page
    .getByRole('navigation', { name: 'Аялал бүтээх алхмууд' })
    .getByRole('button', { name: /Урьдчилан харах ба нийтлэх/ })
    .click();
  const preview = page.getByRole('article', { name: 'Харилцагчид харагдах байдал' });
  await page.getByRole('button', { name: 'Англи', exact: true }).click();
  await expect(preview.getByRole('heading', { name: 'Gobi tour' })).toBeVisible();
  await expect(preview).toContainText('Easy');
  await expect(preview).toContainText(summary);
});

test('the itinerary step translates its days with the same language select', async ({
  page,
  tms,
  errors,
}) => {
  const tour = await tms.tours.create({
    name: `Говь ${unique()}`,
    contentLanguage: 'mn',
    durationDays: 2,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({
    id: draft.id,
    days: [{ dayNumber: 1, title: 'Хонгорын элс', location: 'Сэврэй' }],
  });

  await page.goto(`/tms/tours/${tour.id}/builder?step=itinerary`);
  await pickLanguage(page, 'Англи');

  const title = page.getByRole('textbox', { name: 'Гарчиг (EN)' });

  await title.fill('Khongor dunes');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хадгалах', exact: true }).click();
  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).days[0]?.translations.en?.title)
    .toBe('Khongor dunes');
  await languageSelect(page).click();
  await expect(page.getByRole('option', { name: /^Англи/ })).toContainText('Орчуулаагүй: 1');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(title).toHaveValue('Khongor dunes');
  expect(errors).toEqual([]);
});
