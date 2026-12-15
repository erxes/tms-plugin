import { expect, expectAccessible, test } from './fixtures.ts';
import { openDeparture } from './tours.ts';

test('the seat holds page lists live holds and releases one back on sale', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 5);

  await tms.holds.create({ departureId: departure.id, seats: 2 });

  await page.goto('/tms/holds');
  await page.getByRole('searchbox', { name: 'Хайх' }).fill(departure.code);

  const row = page.getByRole('row').filter({ hasText: departure.code });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Идэвхтэй');
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('holds.png') });

  await row.getByRole('button', { name: 'Чөлөөлөх' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Чөлөөлөх' }).click();
  await expect(row).toHaveCount(0);
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(0);

  // Released holds show when asked, and the choice stays in the address.
  await page.getByRole('combobox', { name: 'Төлөв' }).selectOption('released');
  await expect(row).toContainText('Чөлөөлсөн');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Төлөв' })).toHaveValue('released');
  await expect(row).toHaveCount(1);
});
