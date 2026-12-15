import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

test('the payments page lists every booking’s invoices and opens the booking of one', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 5);
  const name = `Тэмүүлэн ${unique()}`;

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: name }],
  });

  await tms.payments.record({ bookingId: booking.id, amount: 100_000, note: 'Хаан банк' });

  await page.goto('/tms/payments');
  await page.getByRole('searchbox', { name: 'Хайх' }).fill(booking.number);

  const row = page.getByRole('row').filter({ hasText: booking.number });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Төлсөн');
  await expect(row).toContainText(departure.code);
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('payments.png') });

  // A status the invoice lacks hides it; the choice stays in the address.
  await page.getByRole('combobox', { name: 'Төлөв' }).selectOption('pending');
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Төлөв' })).toHaveValue('pending');
  await page.getByRole('combobox', { name: 'Төлөв' }).selectOption('paid');

  await row.getByText(booking.number, { exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last()).toBeVisible();
});
