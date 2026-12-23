import type { Page } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture, quietDay } from './tours.ts';

const checkChart = async (page: Page) => {
  const chart = page.getByRole('figure');
  const points = chart.getByRole('listitem');
  await expect(points).toHaveCount(2);
  await expect(points.first()).toContainText('₮20,000.00');
  await expect(points.first()).toContainText('8,000.00');
  await expect(points.last()).toContainText('-₮1,000.00');
  await chart.getByRole('button', { name: 'Огноогоор' }).click();
  await expect(points).toHaveCount(1);
  await expect(points).toContainText('30,000.00');
  await expect(points).toContainText('19,000.00');
  await expect(points).toContainText('₮11,000.00');
};

test('profit, cash and channel sales use the same departure period', async ({
  page,
  tms,
}, info) => {
  const date = await quietDay(tms, info.project.name === 'dark' ? 780 : 520);
  const dep = await openDeparture(tms, 8, date);
  const second = await openDeparture(tms, 6, date);

  const channel = await tms.channels.create({
    name: 'Говь ' + unique(),
    kind: 'agent',
    commissionPercent: 10,
  });

  await tms.listings.save({ channelId: channel.id, tourId: dep.tourId, allocation: 4 });

  const sale = await tms.bookings.create({
    departureId: dep.id,
    channelId: channel.id,
    passengers: [{ firstName: 'Бат' }, { firstName: 'Номин' }],
  });

  await tms.bookings.confirm({ id: sale.id });
  await tms.payments.record({ bookingId: sale.id, amount: 750_000, note: 'Банк' });
  await tms.costs.addPlanned({
    departureId: dep.id,
    description: 'Гэр бааз',
    quantity: 2,
    unitCost: 300_000,
    currency: 'MNT',
  });

  const direct = await tms.bookings.create({
    departureId: second.id,
    passengers: [{ firstName: 'Од' }],
  });

  await tms.bookings.confirm({ id: direct.id });
  await tms.costs.addPlanned({
    departureId: second.id,
    description: 'Тээвэр',
    quantity: 1,
    unitCost: 1_100_000,
    currency: 'MNT',
  });
  const url = '/tms/reports?period=' + date + '..' + date;
  await page.goto(url);
  const totals = page.getByRole('region', { name: 'MNT-ийн нийт дүн' });
  await expect(totals).toContainText('₮11,000.00');
  await expect(totals).toContainText('₮7,500.00');
  await expect(totals).toContainText('Төлөвлөсөн дүн орсон');
  await expect(page.getByRole('row').filter({ hasText: second.code })).toContainText('-10%');
  const sales = page.getByRole('row').filter({ hasText: channel.name });
  await expect(sales).toContainText('₮18,000.00');
  await expect(sales).toContainText('67%');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('report.png') });
  await checkChart(page);
  await page.getByRole('button', { name: 'Хэрхэн тооцдог вэ?' }).click();
  await expect(page.getByText(/Баталгаажсан захиалгын дүнгээс/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Төлбөр', exact: true }).click();
  await expect(page).toHaveURL(/columns=payments/);
  await page.reload();
  await expect(page.getByRole('figure').getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('columnheader', { name: 'Буцаан олгосон төлбөр' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: dep.code })).toContainText('₮7,500.00');
  await page.goto(url + '&channel=' + channel.id);
  await expect(sales).toContainText('₮18,000.00');
  await expect(totals).toHaveCount(0);
  await expect(page.getByRole('figure')).toContainText('Шимтгэл 10%');
  await expect(page.getByRole('figure')).toContainText('₮18,000.00');
  await expect(page.getByRole('columnheader', { name: 'Борлуулалтын хувь' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('channel.png') });
  await page.getByRole('button', { name: 'Бүх сувгийг харах' }).click();
  await expect(totals).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText(dep.code, { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('phone.png') });
  await expect
    .poll(() => totals.evaluate((element) => element.scrollWidth <= element.clientWidth))
    .toBe(true);
});

test('phone filters switch to a full month and clear an empty report', async ({ page, tms }) => {
  const empty = await quietDay(tms, 1100);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tms/reports?period=' + empty + '..' + empty);
  await expect(page.getByText('Энэ хугацаанд хуваарь алга')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Бүх багана' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Шүүлтүүр', exact: true }).click();

  const month = await page.evaluate(() => {
    const today = new Date();
    const year = today.getFullYear();
    const index = today.getMonth();
    const end = new Date(year, index + 1, 0).getDate();
    const prefix = year + '-' + String(index + 1).padStart(2, '0') + '-';

    return prefix + '01..' + prefix + end;
  });

  await page.getByRole('option', { name: 'Энэ сар', exact: true }).click();
  await expect(page).toHaveURL('/tms/reports?period=' + month);
  await page.getByRole('button', { name: 'Шүүлтүүр хасах', exact: true }).click();
  await expect(page).toHaveURL('/tms/reports');
});
