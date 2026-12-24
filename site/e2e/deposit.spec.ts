import { expect, test } from '@playwright/test';
import { at, seeded, tourOf } from './helpers.ts';
import { TEST_GATEWAY } from './stack.ts';
import { bookingsOn, office, openDate } from './staff.ts';
import { contact, name, visitor } from './steps.ts';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

test('a phone that is no number is asked again; the deposit paid, the balance can be paid at once', async ({
  page,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8, 90);

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await name(page, 1);
  await page.getByLabel('Your name').fill('Booker Synthetic');
  await page.getByLabel('Email').fill('booker@example.test');
  await page.getByLabel('Phone').fill('abc');
  await page.getByRole('button', { name: 'Review the booking' }).click();
  await expect(page.getByText('Write a phone number, like +976 9911 2233')).toBeVisible();
  await contact(page);
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(page.getByText('Not paid yet')).toBeVisible();

  const [booking] = await bookingsOn(staff, date.id);
  const id = booking?.id ?? '';
  const total = booking?.totalAmount ?? 0;
  const deposit = Math.floor(total / 4);

  // The office asks for a deposit now and the rest before the trip.
  await staff.tms.bookings.setSchedule({
    id,
    rows: [
      { kind: 'deposit', dueDate: '2026-01-01', amount: deposit },
      { kind: 'balance', dueDate: date.startDate, amount: total - deposit },
    ],
  });
  await page.reload();

  /** Asks for an invoice on the page, then pays it through the test gateway. */
  const pay = async () => {
    await page.getByRole('button', { name: `Pay with ${TEST_GATEWAY}` }).click();
    await expect(page.getByText(/^Pay ₮[\d,]+$/)).toBeVisible();

    const { payments } = await staff.tms.bookings.get({ id });
    const open = payments.find((payment) => payment.status === 'pending');

    await staff.core.payments.payTestInvoice({ id: open?.invoiceId ?? '' });
  };

  await pay();
  // The deposit's invoice leaves the page once it's paid, with no reload.
  await expect(page.getByText(/^Pay ₮[\d,]+$/)).toHaveCount(0, { timeout: 20_000 });
  expect((await staff.tms.bookings.get({ id })).toPay).toBe(total - deposit);
  await pay();
  await expect(page.getByText('Everything is paid.')).toBeVisible({ timeout: 20_000 });
});
