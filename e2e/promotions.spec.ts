import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { act } from './records.ts';
import { openDeparture } from './tours.ts';

test('a promo code made in the side panel takes its percent off a booking, counts the use and switches off', async ({
  page,
  pluginURL,
  tms,
}, result) => {
  const code = `SPRING${unique().toUpperCase()}`;
  const departure = await openDeparture(tms, 5);

  await seeSettings(page, pluginURL, { defaultCurrency: null });
  await page.goto('/tms/settings/promotions');
  await page.getByRole('button', { name: 'Шинэ промо код' }).first().click();
  await page.getByRole('textbox', { name: 'Код' }).fill(code.toLowerCase());
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill('Хаврын урамшуулал');
  await page.getByRole('spinbutton', { name: 'Хувь' }).fill('10');
  const minimum = page.getByRole('spinbutton', { name: 'Захиалгын доод дүн' });
  await minimum.fill('100');
  await page.getByRole('button', { name: 'Промо код үүсгэх' }).click();
  await expect(page.getByRole('button', { name: /^Валют/ })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await page.getByRole('button', { name: /^Валют/ }).click();
  await page.getByPlaceholder('Хайх').fill('MNT');
  await page.getByRole('option', { name: 'MNT' }).click();
  const limits = page.getByRole('button', { name: /Огноо, аялал ба ашиглах хязгаар/ });
  const usage = page.getByRole('spinbutton', { name: 'Нийт захиалгын тоо' });
  await limits.click();
  await usage.fill('0');
  await limits.click();
  await expect(usage).toBeHidden();
  await page.getByRole('button', { name: 'Промо код үүсгэх' }).click();
  await expect(usage).toBeVisible();
  await expect(page.getByText('Хамгийн багадаа 1', { exact: true })).toBeVisible();
  await usage.fill('5');
  await limits.click();
  await expect(usage).toBeHidden();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Промо код үүсгэх' }).click();
  await expect
    .poll(async () => (await tms.promotions.list({ search: code })).items)
    .toMatchObject([
      { code, percent: 10, usageLimit: 5, state: 'live', currency: 'MNT', minSubtotal: 10_000 },
    ]);

  // The new code opens in the panel, as every record does.
  await expect(page.getByText('Хаврын урамшуулал').last()).toBeVisible();
  await page.screenshot({ path: result.outputPath('promotion-panel.png') });

  const booking = await tms.bookings.create({
    departureId: departure.id,
    contactName: 'Номин',
    contactEmail: `nomin.${unique()}@example.mn`,
    promoCode: code.toLowerCase(),
    passengers: [{ firstName: 'Номин' }],
  });

  expect(booking.totalAmount).toBe(Math.round(booking.price.subtotal * 0.9));

  await act(page, 'Унтраах');
  await expect
    .poll(async () => (await tms.promotions.list({ search: code })).items)
    .toMatchObject([{ state: 'disabled', uses: 1 }]);

  await page.goto('/tms/settings/promotions');

  const row = page.getByRole('row').filter({ hasText: code });

  await expect(row).toContainText('10%');
  await expect(row).toContainText('1 / 5');
  await expect(row).toContainText('Унтраасан');
  await page.screenshot({ path: result.outputPath('promotions.png') });
  await row.getByRole('cell', { name: code, exact: true }).click();
  await page.getByRole('button', { name: 'Засах', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Код', exact: true })).not.toBeEditable();
  await expect(page.getByRole('combobox', { name: 'Хөнгөлөлт' })).toHaveCount(0);
  await expect(page.getByText('Ашиглагдсан промо кодын код, төрөл өөрчлөгдөхгүй')).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Хувь' }).fill('12');
  await page.getByRole('button', { name: 'Хадгалах', exact: true }).click();
  await expect
    .poll(async () => (await tms.promotions.list({ search: code })).items)
    .toMatchObject([{ code, uses: 1, kind: 'percent', percent: 12, state: 'disabled' }]);

  await page.goto(`/tms/bookings/${booking.id}`);
  await expect(page.getByText(`${code} · −`)).toBeVisible();
});
