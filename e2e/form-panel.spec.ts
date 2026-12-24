import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { actOnRow, formPanel } from './records.ts';
import { openDeparture } from './tours.ts';

test('a list’s form opens beside the page: to add a row, change it, or leave it', async ({
  page,
  tms,
}, info) => {
  const dep = await openDeparture(tms, 4);
  const title = 'Тасалбар ' + unique();

  await page.goto(`/tms/departures/${dep.id}?tab=readiness`);

  const add = page.getByRole('button', { name: 'Даалгавар нэмэх' });
  const panel = formPanel(page);
  const field = panel.getByRole('textbox', { name: 'Даалгавар', exact: true });

  await add.click();
  await expect(panel).toHaveAccessibleName('Шинэ даалгавар');
  await expect(field).toBeFocused();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('task-panel.png') });
  await field.fill(title);
  await panel.getByRole('button', { name: 'Даалгавар нэмэх' }).click();
  await expect(panel).toHaveCount(0);

  const row = page.getByRole('row').filter({ hasText: title });
  const toast = page.getByRole('dialog', { name: 'Бүртгэл үүслээ' });

  // The next form takes the toast down before its time: it would cover Save.
  await expect(toast).toBeVisible();
  await actOnRow(page, row, 'Засах');
  await expect(field).toHaveValue(title);
  await expect(toast).toHaveCount(0, { timeout: 2000 });
  await panel.getByRole('checkbox', { name: 'Заавал' }).click();
  await panel.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(panel).toHaveCount(0);
  await expect(row).toContainText(`${title} *`);
  expect(await tms.tasks.list({ departureId: dep.id })).toMatchObject([{ title, required: true }]);

  // Untouched, it closes at once; with something typed, it asks first.
  await add.click();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await add.click();
  await field.fill('Хагас');
  await panel.getByRole('button', { name: 'Хаах' }).click();
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(field).toHaveValue('Хагас');
  await panel.getByRole('button', { name: 'Хаах' }).click();
  await page.getByRole('button', { name: 'Гарах' }).click();
  await expect(panel).toHaveCount(0);
  expect(await tms.tasks.list({ departureId: dep.id })).toHaveLength(1);
});
