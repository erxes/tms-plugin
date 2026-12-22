import { expect, expectAccessible, test, unique } from './fixtures.ts';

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
  const languages = page.getByRole('group', { name: 'Агуулгын хэл' });
  const english = languages.getByRole('button', { name: /^Англи/ });
  const original = languages.getByRole('button', { name: /^Монгол/ });
  const name = page.getByRole('textbox', { name: 'Нэр', exact: true });
  const difficulty = page.getByRole('textbox', { name: 'Хүндрэл', exact: true });
  const save = page.getByRole('button', { name: 'Англи орчуулга хадгалах' });
  await english.click();
  await expect(name).toHaveAttribute('placeholder', tour.name);
  await expect(difficulty).toHaveAttribute('placeholder', tour.difficulty);
  await expect(page.getByRole('textbox', { name: 'Код', exact: true })).toHaveCount(0);
  await name.fill('Gobi tour');
  await original.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(name).toHaveValue('Gobi tour');
  await difficulty.fill('Easy');
  await save.click();
  await expect(page.getByText('Орчуулга хадгалагдлаа', { exact: true })).toBeVisible();
  await expect(english).toContainText('Орчуулсан');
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
  await original.click();
  await expect(name).toHaveValue(tour.name);
  await expect(difficulty).toHaveValue(tour.difficulty);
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
