import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openResourceWeek } from './resourceWeek.ts';

test('the weekly schedule fits its controls on a phone and clears an empty search', async ({
  page,
  tms,
}) => {
  const name = 'A Driver ' + unique();
  await tms.resources.create({ name, type: 'driver' });
  await page.setViewportSize({ width: 390, height: 844 });
  await openResourceWeek(page, {});
  await expect(page.getByRole('link', { name: 'Долоо хоногийн хуваарь' })).toHaveCount(0);

  const previous = page.getByRole('button', { name: 'Өмнөх долоо хоног' });
  const next = page.getByRole('button', { name: 'Дараагийн долоо хоног' });
  await expect(next).toBeEnabled();
  await expect(previous).toBeInViewport();
  expect((await previous.boundingBox())?.y).toBe((await next.boundingBox())?.y);

  const schedule = page.getByRole('region', { name: 'Долоо хоногийн хуваарь' });
  await expect(schedule).toBeVisible();
  await openResourceWeek(page, { search: 'missing-' + unique() });
  await expect(schedule).toHaveCount(0);
  await page.getByRole('button', { name: 'Шүүлтүүр цэвэрлэх' }).click();
  await expect(schedule).toBeVisible();
  await openResourceWeek(page, { search: name });
  await expect(schedule.getByText(name, { exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('long checklist tasks and reasons wrap on a phone and remain one entry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const [path, add, label] of [
    ['checklist', 'Даалгавар нэмэх', 'Жагсаалтын даалгавар'],
    ['reasons', 'Шалтгаан нэмэх', 'Захиалгад'],
  ] as const) {
    await page.goto('/tms/settings/' + path);
    await page.getByRole('button', { name: add }).first().click();
    const field = page.getByRole('textbox', { name: label, exact: true }).last();

    const line =
      'Аяллын өмнө жолооч, тээврийн хэрэгсэл болон байрны захиалгыг дахин баталгаажуулах';

    await field.fill(line);
    await expect(field).toHaveValue(line);
    await expect
      .poll(() => field.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeLessThanOrEqual(1);
    await expectAccessible(page);
  }
});
