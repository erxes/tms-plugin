import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

test('the payments page lists every booking’s invoices and opens one in the side panel, with its booking', async ({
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

  const row = page.getByRole('row').filter({ hasText: booking.number });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Төлсөн');
  await expect(row).toContainText(departure.code);
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('payments.png') });

  await row.getByText(booking.number, { exact: true }).click();

  const panel = page.getByRole('tabpanel').last();

  await expect(panel).toContainText(departure.code);
  await expect(panel).toContainText('Төлсөн');
  await panel.getByRole('button', { name: booking.number }).click();
  await expect(page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last()).toBeVisible();
});
