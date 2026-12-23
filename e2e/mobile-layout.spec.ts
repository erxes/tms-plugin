import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('the weekly schedule fits its controls on a phone and clears an empty search', async ({
  page,
  tms,
}) => {
  const name = 'A Driver ' + unique();
  await tms.resources.create({ name, type: 'driver' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tms/resources');
  await page.getByRole('link', { name: 'Долоо хоногийн хуваарь' }).click();

  const previous = page.getByRole('button', { name: 'Өмнөх долоо хоног' });
  const next = page.getByRole('button', { name: 'Дараагийн долоо хоног' });
  await expect(next).toBeEnabled();
  await expect(previous).toBeInViewport();
  expect((await previous.boundingBox())?.y).toBe((await next.boundingBox())?.y);

  const search = page.getByRole('searchbox', { name: 'Нөөц хайх' });
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('combobox', { name: 'Төрөл' })).toBeInViewport({ ratio: 1 });
  expect((await search.boundingBox())?.width).toBeGreaterThan(120);
  await search.fill('missing-' + unique());
  await expect(page.getByText('Шүүлтүүрт тохирох нөөц олдсонгүй')).toBeVisible();
  await page.getByRole('button', { name: 'Шүүлтүүрийг арилгах' }).click();
  await expect(search).toHaveValue('');
  const schedule = page.getByRole('region', { name: 'Долоо хоногийн хуваарь' });
  await expect(schedule).toBeVisible();
  await search.fill(name);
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
