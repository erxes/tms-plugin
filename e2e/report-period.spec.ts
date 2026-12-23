import { readFile } from 'node:fs/promises';
import { expect, expectAccessible, test } from './fixtures.ts';
import { inDays, openDeparture, quietDay } from './tours.ts';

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

test('the tour filter scopes both reports and their exports within the selected dates', async ({
  page,
  tms,
}, info) => {
  const date = await quietDay(tms, info.project.name === 'dark' ? 1320 : 1210);
  const first = await openDeparture(tms, 4, date);
  const second = await openDeparture(tms, 5, date);
  const tour = await tms.tours.get({ id: first.tourId });

  for (const departure of [first, second]) {
    const booking = await tms.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Туяа' }],
    });

    await tms.bookings.confirm({ id: booking.id });
  }

  const url = '/tms/reports?period=' + date + '..' + date;
  await page.goto(url);
  const other = page.getByText(second.code, { exact: true });

  const sales = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Суваг тус бүрийн борлуулалт' }),
  });

  await expect(other).toBeVisible();
  await expect(sales).toContainText('20,000.00');
  await expect(page.getByRole('button', { name: 'Энэ сар', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();
  await expect(page.getByRole('option', { name: 'Өмнөх сар' })).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('report-filters.png'), animations: 'disabled' });
  await page.getByRole('option', { name: 'Аялал', exact: true }).click();
  await page.getByPlaceholder('Хайх').fill(tour.code);
  await page.getByRole('option', { name: tour.code + ' · ' + tour.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp('tourId=' + tour.id));
  await expect(sales).toContainText('10,000.00');
  await expect(other).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Аялал: ' + tour.code })).toBeVisible();
  await expect(page.getByText(first.code, { exact: true })).toBeVisible();
  await expect(other).toHaveCount(0);
  await expect(sales).toContainText('10,000.00');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Шүүлтүүр хасах' })).toHaveCount(2);
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('report-filters-phone.png') });
  const downloads = page.getByRole('button', { name: 'CSV татах' });
  const [file] = await Promise.all([page.waitForEvent('download'), downloads.first().click()]);
  const profitCsv = await readFile(await file.path(), 'utf8');
  expect(profitCsv).toContain(first.code);
  expect(profitCsv).not.toContain(second.code);

  const [channelFile] = await Promise.all([
    page.waitForEvent('download'),
    downloads.last().click(),
  ]);

  expect(await readFile(await channelFile.path(), 'utf8')).toContain('10000.00');

  await page.getByRole('button', { name: 'Шүүлтүүр хасах' }).last().click();
  await expect(page).toHaveURL(url);
  await expect(other).toBeVisible();
  await expect(sales).toContainText('20,000.00');
});
