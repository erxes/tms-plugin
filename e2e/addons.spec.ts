import { expect, expectAccessible, test } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a member offers an add-on on a tour, a passenger takes it and the booking charges it', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    contactName: 'Сараа Бат',
    passengers: [{ firstName: 'Сараа' }, { firstName: 'Тэмүүлэн' }],
  });

  await page.goto(`/tms/tours/${departure.tourId}`);
  await openTab(page, 'Нэмэлт үйлчилгээ');
  // Core writes the tab to the address a moment later; a panel opened before that loses the tab.
  await expect(page).toHaveURL(/[?&]tab=addons/);
  // The add-on is made in the side panel, which then shows it, on sale.
  await page.getByRole('button', { name: 'Шинэ нэмэлт үйлчилгээ' }).click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill('Морь унах');
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('500');
  await page.getByRole('button', { name: 'Нэмэлт үйлчилгээ нэмэх' }).click();
  await expect(page.getByRole('tabpanel').last()).toContainText('Идэвхтэй');
  await expect(
    page.getByRole('row', { name: /Морь унах ₮500\.00 Аялагч тус бүрд/u }),
  ).toBeVisible();
  await expectAccessible(page);

  await page.goto(`/tms/bookings/${booking.id}`);
  await openTab(page, 'Аялагчид');
  await page.getByRole('button', { name: 'Нэмэлт үйлчилгээ нэмэх' }).click();
  await page.getByRole('combobox', { name: 'Аялагч' }).click();
  await page.getByRole('option', { name: 'Тэмүүлэн' }).click();
  await page.getByRole('button', { name: 'Нэмэлт үйлчилгээ нэмэх' }).last().click();

  await expect(
    page.getByRole('row').filter({ hasText: 'Морь унах' }).filter({ hasText: 'Тэмүүлэн' }),
  ).toBeVisible();
  await expect
    .poll(async () => (await tms.bookings.get({ id: booking.id })).totalAmount)
    .toBe(2_050_000);

  // The schedule plans the new total: what is left to pay includes the add-on.
  await openTab(page, 'Төлбөр');
  await expect(
    page.getByRole('row', { name: /^Үлдэгдэл .* ₮20,500\.00 ₮0\.00 Төлөх$/u }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
