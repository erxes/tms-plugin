import type { Locator } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

const checks = (table: Locator) => ({
  rows: table.getByRole('checkbox', { name: 'Мөр сонгох', exact: true }),
  all: table.getByRole('checkbox', { name: 'Бүх мөрийг сонгох', exact: true }),
});

test('suppliers can be selected individually, all together and cleared', async ({
  page,
  tms,
}, info) => {
  const name = `Бааз ${unique()}`;

  await tms.suppliers.create({ name: `${name} A` });
  await tms.suppliers.create({ name: `${name} B` });
  await page.goto(`/tms/suppliers?searchValue=${encodeURIComponent(name)}`);

  const { rows, all } = checks(page.getByRole('table'));

  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await expect(rows.first()).toBeChecked();
  await expect(rows.last()).not.toBeChecked();
  await expect(page.getByText('1 сонгосон', { exact: true })).toHaveCount(0);
  await all.click();
  await expect(all).toBeChecked();
  await expect(rows.last()).toBeChecked();
  await expect(rows.first()).toBeChecked();
  await expect(page.getByText('2 сонгосон', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('suppliers.png') });
  await expectAccessible(page);
  await all.click();
  await expect(rows.first()).not.toBeChecked();
  await expect(rows.last()).not.toBeChecked();
  await rows.last().click();
  await page.reload();
  await expect(rows.last()).not.toBeChecked();
});

test('an empty filtered table has no select-all checkbox', async ({ page }) => {
  await page.goto(`/tms/suppliers?searchValue=${unique()}`);
  await expect(page.getByText('0 бүртгэл', { exact: true })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('checkbox')).toHaveCount(0);
});

test('service selection follows the same supplier from table to mobile cards', async ({
  page,
  tms,
}) => {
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

  // Cross the card breakpoint within core's mobile layout. Switching the whole app
  // layout at 1024px remounts the page and starts a fresh selection.
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`/tms/suppliers/${supplier.id}?tab=services`);

  const { rows, all } = checks(page.getByRole('table').filter({ hasText: 'Майхан' }));

  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await all.click();
  await expect(rows.last()).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });

  const mobile = checks(page.locator('body'));

  await expect(page.getByText('2 сонгосон', { exact: true })).toBeVisible();
  await expect(mobile.all).toBeChecked();
  await mobile.all.click();
  await expect(mobile.rows.last()).not.toBeChecked();
  await mobile.rows.last().click();
  await expect(mobile.all).toHaveAttribute('aria-checked', 'mixed');
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(rows.last()).toBeChecked();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(rows.last()).not.toBeChecked();
  await expect(all).not.toBeChecked();
  await expect(rows.first()).not.toBeChecked();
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

test('a grouped list shows checkboxes without hover and selects across status groups', async ({
  page,
  tms,
}) => {
  const name = `Бааз ${unique()}`;
  const first = await tms.suppliers.create({ name: `${name} A` });
  await tms.suppliers.create({ name: `${name} B` });
  await tms.suppliers.setStatus({ id: first.id, status: 'approved' });
  await page.goto(`/tms/suppliers?searchValue=${encodeURIComponent(name)}`);
  await page.getByRole('button', { name: 'Харагдац', exact: true }).click();
  await page.getByRole('button', { name: 'Жагсаалт', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);

  const all = page.getByRole('checkbox', { name: 'Бүх мөрийг сонгох', exact: true });
  const rows = page.getByRole('listitem').filter({ hasText: name }).getByRole('checkbox');
  await expect(rows).toHaveCount(2);
  await expect
    .poll(() => rows.first().evaluate((box) => box.checkVisibility({ opacityProperty: true })))
    .toBe(true);
  await rows.first().click();
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await all.click();
  await expect(rows.last()).toBeChecked();
  await expect(page.getByText('2 сонгосон', { exact: true })).toBeVisible();
  await all.click();
  await expect(rows.first()).not.toBeChecked();
  await expect(rows.last()).not.toBeChecked();
});
