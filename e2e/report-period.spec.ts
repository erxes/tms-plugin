import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures.ts';
import { openDeparture } from './tours.ts';

test('reports only export departures in the selected period', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 3);

  await page.goto('/tms/reports');
  const row = page.getByText(departure.code, { exact: true });

  const profit = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Хуваарь тус бүрийн ашиг' }) });

  const download = profit.getByRole('button', { name: 'CSV татах' });
  const period = page.getByRole('button', { name: /^Тайлангийн хугацаа/u });

  await expect(row).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);

  expect(await readFile(await file.path(), 'utf8')).toContain(departure.code);
  await period.click();

  // The calendar opens on the start of the default period, before this departure.
  const days = page.getByRole('dialog').locator('[data-day]:not([data-outside]) button');
  await days.first().click();
  await expect(
    page.getByText('Тайлан харахын тулд эхлэх болон дуусах огноог сонгоно уу.'),
  ).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'CSV татах' })).toHaveCount(0);

  await days.nth(1).click();
  await expect(profit.getByText('Энэ хугацаанд хуваарь алга')).toBeVisible();
  await expect(download).toBeDisabled();
});

test('clearing the overview period clears its figures and departures', async ({ page }) => {
  await page.goto('/tms/overview');
  const period = page.getByRole('button', { name: /^Тайлангийн хугацаа/u });
  const departures = page.getByRole('heading', { name: 'Энэ хугацааны хуваарь' });

  await expect(departures).toBeVisible();
  await period.click();
  await page.getByRole('button', { name: 'Цэвэрлэх', exact: true }).click();
  await expect(period).toHaveText('Огноо сонгох');
  await expect(departures).toHaveCount(0);
  await expect(
    page.getByText('Тайлан харахын тулд эхлэх болон дуусах огноог сонгоно уу.'),
  ).toBeVisible();
});
