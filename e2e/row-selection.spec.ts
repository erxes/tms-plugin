import type { Locator } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

const checks = (table: Locator) => ({
  rows: table.getByRole('checkbox', { name: 'Мөр сонгох', exact: true }),
  all: table.getByRole('checkbox', { name: 'Бүх мөрийг сонгох', exact: true }),
});

test('tours can be selected individually, all together and cleared', async ({
  page,
  tms,
}, info) => {
  const name = `Аялал ${unique()}`;

  for (const letter of ['A', 'B']) {
    await tms.tours.create({ name: `${name} ${letter}`, currency: 'MNT', durationDays: 1 });
  }

  await page.goto(`/tms/tours?searchValue=${encodeURIComponent(name)}`);

  const { rows, all } = checks(page.getByRole('table'));

  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await expect(rows.first()).toBeChecked();
  await expect(rows.last()).not.toBeChecked();
  await expect(page.getByText('1 сонгосон', { exact: true })).toBeVisible();
  await all.click();
  await expect(all).toBeChecked();
  await expect(rows.last()).toBeChecked();
  await expect(rows.first()).toBeChecked();
  await expect(page.getByText('2 сонгосон', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('tours.png') });
  await expectAccessible(page);
  await all.click();
  await expect(rows.first()).not.toBeChecked();
  await expect(rows.last()).not.toBeChecked();
  await rows.last().click();
  await page.reload();
  await expect(rows.last()).not.toBeChecked();
});

test('an empty filtered table has no select-all checkbox', async ({ page }) => {
  await page.goto(`/tms/tours?searchValue=empty-${unique()}`);
  await expect(page.getByText('0 бүртгэл', { exact: true })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('checkbox')).toHaveCount(0);
});

test('supplier services have no selection on desktop or mobile', async ({ page, tms }) => {
  const supplier = await tms.suppliers.create({ name: `Бааз ${unique()}` });

  for (const name of ['Гэр', 'Майхан']) {
    await tms.suppliers.addService({
      supplierId: supplier.id,
      name,
      unitCost: 2500,
      currency: 'USD',
      category: 'accommodation',
      unit: 'per_night',
    });
  }

  await page.goto(`/tms/suppliers/${supplier.id}?tab=services`);

  for (const width of [900, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const rows = page.getByRole(width < 768 ? 'listitem' : 'row');

    for (const name of ['Гэр', 'Майхан']) {
      const row = rows.filter({ hasText: name });
      await expect(row).toBeVisible();
      await expect(row.getByRole('checkbox')).toHaveCount(0);
    }

    await expect(checks(page.locator('body')).all).toHaveCount(0);
  }
});

test('departures keep one selection column and their export action', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 3);

  await page.goto(`/tms/departures?searchValue=${encodeURIComponent(departure.code)}`);

  const { rows, all } = checks(page.getByRole('table'));

  await expect(rows).toHaveCount(1);
  await all.click();
  await expect(rows).toBeChecked();
  await expect(page.getByRole('button', { name: 'CSV татах' })).toBeEnabled();
  await expect(page.getByText('1 сонгосон', { exact: true })).toBeVisible();
});

test('suppliers have no selection in table or grouped view', async ({ page, tms }) => {
  const name = `Бааз ${unique()}`;
  const first = await tms.suppliers.create({ name: `${name} A` });
  await tms.suppliers.create({ name: `${name} B` });
  await tms.suppliers.setStatus({ id: first.id, status: 'approved' });
  await page.goto(`/tms/suppliers?searchValue=${encodeURIComponent(name)}`);
  const table = page.getByRole('table');
  await expect(table.getByRole('row').filter({ hasText: name })).toHaveCount(2);
  await expect(table.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Харагдац', exact: true }).click();
  await page.getByRole('button', { name: 'Жагсаалт', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: name })).toHaveCount(2);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});
