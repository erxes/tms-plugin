import { expect, expectAccessible, test } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

const thirtyDown = {
  depositKind: 'percent' as const,
  deposit: 30,
  balanceDaysBefore: 14,
  installments: 0,
};

test('a booking pays by its tour’s terms: the deposit first, edited and paid in the office', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 4);

  await tms.tours.update({ id: departure.tourId, paymentTerms: thirtyDown });

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Сараа' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await openTab(page, 'Төлбөр');

  const deposit = page.getByRole('row', { name: /^Урьдчилгаа/u });
  const balance = page.getByRole('row', { name: /^Үлдэгдэл/u });

  await expect(deposit).toContainText('Дараах');
  await expect(deposit).toContainText('MNT 3,000.00');
  await expect(balance).toContainText('MNT 7,000.00');
  await expectAccessible(page);

  // Edit the split: the rows must still add up to the total.
  await page.getByRole('button', { name: 'Хуваарь засах' }).click();
  await page.getByRole('textbox', { name: 'Дүн' }).first().fill('4000');
  await page.getByRole('textbox', { name: 'Дүн' }).last().fill('6000');
  await expect(page.getByText('MNT 10,000.00 / нийт MNT 10,000.00')).toBeVisible();
  await page.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(deposit).toContainText('MNT 4,000.00');
  await expect(balance).toContainText('MNT 6,000.00');

  // Recording the deposit pays its row; the balance is next.
  await page.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  await page.getByRole('spinbutton', { name: 'Дүн' }).fill('4000');
  await page.getByRole('button', { name: 'Төлбөр бүртгэх' }).last().click();
  await expect(deposit).toContainText('Төлсөн');
  await expect(balance).toContainText('Дараах');

  const { schedule } = await tms.bookings.get({ id: booking.id });

  expect(schedule.map(({ kind, amount, status }) => [kind, amount, status])).toEqual([
    ['deposit', 400_000, 'paid'],
    ['balance', 600_000, 'due'],
  ]);
  expect(errors).toEqual([]);
});
