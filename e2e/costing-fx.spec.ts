import { readFile } from 'node:fs/promises';
import { expect, expectAccessible, test } from './fixtures.ts';
import { actOnRow } from './records.ts';
import { openDeparture } from './tours.ts';

const copy = {
  mn: {
    actions: 'Үйлдэл',
    plan: 'Зардал төлөвлөх',
    add: 'Төлөвлөсөн зардал нэмэх',
    description: 'Тайлбар',
    currency: 'Валют',
    unitCost: 'Нэгжийн өртөг',
    rate: 'Ханш (1 USD тутамд MNT)',
    record: 'Бодит бүртгэх',
    saveActual: 'Бодит зардал бүртгэх',
    profit: 'Хуваарь тус бүрийн ашиг',
    allColumns: 'Бүх багана',
    actualMargin: 'Бодит ашиг',
    exportCsv: 'CSV татах',
  },
  en: {
    actions: 'Actions',
    plan: 'Plan a cost',
    add: 'Add planned cost',
    description: 'Description',
    currency: 'Currency',
    unitCost: 'Unit cost',
    rate: 'Rate (MNT per 1 USD)',
    record: 'Record actual',
    saveActual: 'Record actual cost',
    profit: 'Profit per departure',
    allColumns: 'All columns',
    actualMargin: 'Actual margin',
    exportCsv: 'Export CSV',
  },
};

for (const language of ['mn', 'en'] as const) {
  test(`independent exchange rates reach cost detail, profitability and CSV (${language})`, async ({
    page,
    tms,
  }) => {
    const words = copy[language];
    const departure = await openDeparture(tms, 8);
    const name = 'Synthetic foreign room';

    await page.addInitScript(
      (locale) => localStorage.setItem('erxes:ui:language', JSON.stringify(locale)),
      language,
    );
    await page.goto(`/tms/departures/${departure.id}?tab=costs`);
    await page.getByRole('button', { name: words.plan, exact: true }).click();
    await page.getByRole('textbox', { name: words.description }).fill(name);
    await page.getByRole('button', { name: `${words.currency} MNT`, exact: true }).click();
    await page.getByRole('option', { name: 'USD', exact: true }).click();
    await page.getByRole('spinbutton', { name: words.unitCost }).fill('1.00');
    await page.getByRole('spinbutton', { name: words.rate }).fill('0.285');
    await page.getByRole('button', { name: words.add, exact: true }).click();

    const line = page.getByRole('row').filter({ hasText: name });

    await expect(line).toContainText('0.285');
    await expect(line).toContainText('0.29');
    await tms.operations.markReady({ id: departure.id });
    await tms.departures.start({ id: departure.id });
    await page.reload();
    await actOnRow(page, line, words.record, words.actions);

    const rate = page.getByRole('spinbutton', { name: words.rate });

    await expect(rate).toHaveValue('');
    await rate.fill('0.435');
    await page.getByRole('button', { name: words.saveActual, exact: true }).click();
    await expect(line).toContainText('0.285');
    await expect(line).toContainText('0.435');
    await expect(line).toContainText('0.44');
    await expectAccessible(page);

    await page.goto('/tms/reports');

    const profit = page.locator('section').filter({
      has: page.getByRole('heading', { name: words.profit, exact: true }),
    });

    const report = profit.getByRole('row').filter({ hasText: departure.code });

    await profit.getByRole('button', { name: words.allColumns, exact: true }).click();
    await expect(profit.getByRole('columnheader', { name: words.actualMargin })).toBeVisible();
    await expect(report).toContainText('₮0.29');
    await expect(report).toContainText('₮0.44');
    await expect(report).toContainText('0.15');

    const [file] = await Promise.all([
      page.waitForEvent('download'),
      profit.getByRole('button', { name: words.exportCsv }).click(),
    ]);

    const csv = await readFile(await file.path(), 'utf8');

    expect(csv.split('\r\n').find((row) => row.startsWith(`${departure.code},`))).toContain(
      ",0.29,0.44,0,'-0.44,'-0.29,'-0.44,0.15,0",
    );
    await expectAccessible(page);
  });
}
