import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures.ts';
import { inDays, openDeparture } from './tours.ts';

test('reports only export departures in the applied period', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 3);

  await page.goto('/tms/reports');
  const row = page.getByText(departure.code, { exact: true });

  const profit = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Хуваарь тус бүрийн ашиг' }),
  });

  const download = profit.getByRole('button', { name: 'CSV татах' });

  await expect(row).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);

  await expect(page.getByRole('region', { name: 'Мэдэгдлүүд' })).toContainText(
    'CSV файл бэлэн боллоо',
  );
  expect(await readFile(await file.path(), 'utf8')).toContain(departure.code);
  await page.getByRole('button', { name: /^Тайлангийн хугацаа:/ }).click();

  const calendar = page.getByRole('dialog', { name: 'Шүүлтүүр нэмэх…' }).getByRole('grid');

  // The calendar starts a month before today, so the two new dates exclude the departure.
  const days = calendar.locator('[data-day]:not([data-outside]) button');

  await days.first().click();
  await expect(row).toBeVisible();
  await expect(download).toBeEnabled();
  await days.nth(1).click();
  await expect(row).toHaveCount(0);
});

test('the overview filter applies a complete date range and keeps it on reload', async ({
  page,
}) => {
  await page.goto('/tms/overview?period=2027-01-01..2027-01-15');
  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();

  const menu = page.getByRole('dialog', { name: 'Шүүлтүүр нэмэх…' });

  await expect(menu.getByRole('option', { name: 'Ирэх 7 хоног' })).toBeVisible();
  await menu.getByRole('option', { name: 'Тайлангийн хугацаа', exact: true }).click();

  const calendar = menu.getByRole('grid');

  await calendar.getByRole('button').filter({ hasText: /^3$/ }).click();
  await expect(page).toHaveURL(/period=2027-01-01\.\.2027-01-15/);
  await expect(page.getByRole('heading', { name: 'Энэ хугацааны хуваарь' })).toBeVisible();
  await calendar.getByRole('button').filter({ hasText: /^8$/ }).click();
  await expect(page).toHaveURL(/period=2027-01-03\.\.2027-01-08/);
  await expect(menu).toBeHidden();

  await page.reload();
  await expect(page.getByRole('button', { name: /^Тайлангийн хугацаа:/ })).toBeVisible();
});

test('clearing the overview period returns to the default window', async ({ page }) => {
  await page.goto('/tms/overview');
  const period = page.getByRole('button', { name: /^Тайлангийн хугацаа:/ });

  const defaultLabel = await period.getAttribute('aria-label');

  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await page.getByRole('option', { name: 'Ирэх 7 хоног', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`period=${inDays(0)}\\.\\.${inDays(7)}`));
  await expect(period).not.toHaveAttribute('aria-label', defaultLabel ?? '');

  await page.getByRole('button', { name: 'Шүүлтүүр хасах', exact: true }).click();
  await expect(page).toHaveURL(/\/tms\/overview$/);
  await expect(period).toHaveAttribute('aria-label', defaultLabel ?? '');
  await expect(page.getByRole('heading', { name: 'Энэ хугацааны хуваарь' })).toBeVisible();
});
