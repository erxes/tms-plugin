import { expect, expectAccessible, test } from './fixtures.ts';
import { act } from './records.ts';
import { openDeparture } from './tours.ts';

test('the seat holds page lists holds and releases one back on sale', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 5);

  await tms.holds.create({ departureId: departure.id, seats: 2 });

  await page.goto('/tms/holds');

  const row = page.getByRole('row').filter({ hasText: departure.code });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Идэвхтэй');
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('holds.png') });

  await row.getByRole('button', { name: 'Чөлөөлөх' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Чөлөөлөх' }).click();
  await expect(row).toContainText('Чөлөөлсөн');
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(0);
});

test('a member holds seats from the seat holds page and releases them from the hold', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 5);

  await page.goto('/tms/holds');
  await page.getByRole('button', { name: 'Суудал барих' }).first().click();
  await page.getByRole('button', { name: /^Хуваарь/ }).click();
  await page.getByPlaceholder('Хайх').fill(departure.code);
  await page.getByRole('option', { name: new RegExp(departure.code) }).click();
  await page.getByRole('spinbutton', { name: 'Суудал' }).fill('3');
  await page.getByRole('spinbutton', { name: 'Минут' }).fill('30');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Суудал барих' }).last().click();

  // The hold opens in the side panel, with its departure.
  const panel = page.getByRole('tabpanel').last();

  await expect(panel).toContainText(departure.code);
  await expect(panel).toContainText('Идэвхтэй');
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(3);
  await page.screenshot({ path: result.outputPath('hold-panel.png') });

  await act(page, 'Чөлөөлөх');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Чөлөөлөх' }).click();
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(0);
  await expect(panel).toContainText('Чөлөөлсөн');
});
