import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('a member plans two entries on one day and drops one they added by mistake', async ({
  page,
  tms,
  errors,
}) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Хангайн аялал ${code}`,
    durationDays: 2,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await page.goto(`/tms/tours/${tour.id}`);
  await page.getByRole('tab', { name: 'Маршрут' }).click();

  const titles = page.getByRole('textbox', { name: /^Гарчиг/ });
  const add = page.getByRole('button', { name: 'Хөтөлбөр нэмэх' });

  // Each day starts with one empty entry.
  await expect(titles).toHaveCount(2);
  await add.first().click();
  await add.last().click();
  await expect(titles).toHaveCount(4);
  await page.getByRole('button', { name: '2-р өдрийн 2-р хөтөлбөрийг хасах' }).click();
  await expect(titles).toHaveCount(3);

  await titles.nth(0).fill('Хархорин');
  await titles.nth(1).fill('Эрдэнэ зуу хийд');
  await titles.nth(2).fill('Орхоны хүрхрээ');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();

  await expect
    .poll(async () => (await tms.itineraries.get({ id: draft.id })).days)
    .toMatchObject([
      { dayNumber: 1, title: 'Хархорин' },
      { dayNumber: 1, title: 'Эрдэнэ зуу хийд' },
      { dayNumber: 2, title: 'Орхоны хүрхрээ' },
    ]);
  // The saved entries come back in the editor, in order.
  await page.reload();
  await page.getByRole('tab', { name: 'Маршрут' }).click();
  await expect(titles).toHaveCount(3);
  await expect(titles.nth(1)).toHaveValue('Эрдэнэ зуу хийд');
  await expect(page.getByText('2-р хөтөлбөр')).toBeVisible();
  expect(errors).toEqual([]);
});
