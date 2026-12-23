import { resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { book, newAddress, signUp } from './accounts.ts';
import { at, noSideScroll, seeded, watch } from './helpers.ts';
import { OUT, TEST_GATEWAY } from './stack.ts';
import { bookingsOn, office } from './staff.ts';
import { officeBrowser } from './staffWeb.ts';
import { visitor } from './steps.ts';

// A signed-in traveller looks after their booking on the real stack: paying by transfer and seeing
// it recorded, keeping receipts, asking to cancel, keeping traveller details up to date; and
// another company's site opens none of it.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

/** A new traveller of Gobi's with a booking of their own; its number, and the office's view of it. */
const bookedTraveller = async (page: Page, tag: string, daysAhead?: number) => {
  const { gobi } = seeded();
  const address = newAddress(tag);

  await signUp(page, gobi, { address, firstName: 'Altan' });

  const date = await book(page, address, daysAhead);
  const number = page.url().split('/').at(-1) ?? '';
  const staff = await office(gobi);
  const [listed] = await bookingsOn(staff, date.id);

  return { gobi, address, number, staff, id: listed?.id ?? '' };
};

/** Pays the booking online through core's test gateway, as the payer's bank would. */
const payOnline = async (page: Page, staff: Awaited<ReturnType<typeof office>>, id: string) => {
  await page.getByRole('button', { name: `Pay with ${TEST_GATEWAY}` }).click();
  await expect(page.getByText(/^Pay ₮/)).toBeVisible();

  const { payments } = await staff.tms.bookings.get({ id });
  const open = payments.find((payment) => payment.status === 'pending');

  await staff.core.payments.payTestInvoice({ id: open?.invoiceId ?? '' });
};

test('A: transfer instructions, the office records the transfer, and the balance follows', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  const { number, staff, id } = await bookedTraveller(page, 'pa');

  await page.getByRole('button', { name: 'Pay by bank transfer' }).click();
  await expect(page.getByText('5000000001')).toBeVisible();
  await expect(page.getByText('Gobi Tours E2E')).toBeVisible();
  await expect(page.getByText(/\(MNT\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Copy Payment reference' }).click();
  expect(await page.evaluate(async () => navigator.clipboard.readText())).toBe(number);
  // Asking how to transfer pays nothing: the booking waits for the office.
  await page.reload();
  await expect(page.getByText('Not paid yet').first()).toBeVisible();

  const { toPay } = await staff.tms.bookings.get({ id });

  await staff.tms.payments.record({
    bookingId: id,
    amount: toPay,
    note: 'Transfer seen on the statement',
  });
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: 'Bank transfer' })).toBeVisible();
  await expect(page.getByText('₮0').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pay', exact: true })).toHaveCount(0);
});

test('B: a paid booking’s receipt, to view and to keep', async ({ page }) => {
  test.setTimeout(120_000);

  const { number, staff, id } = await bookedTraveller(page, 'pb');

  await payOnline(page, staff, id);

  // Core issues the receipt once it sees the invoice paid: the page shows it when it's there.
  const receipts = page.getByRole('region', { name: 'Receipts' });

  await expect(async () => {
    await page.reload();
    await expect(receipts.getByRole('link', { name: 'View' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000, intervals: [2000] });

  const [shown] = await Promise.all([
    page.waitForEvent('popup'),
    receipts.getByRole('link', { name: 'View' }).click(),
  ]);

  await expect(shown.locator('body')).not.toBeEmpty();

  const href = await receipts.getByRole('link', { name: 'Download' }).getAttribute('href');
  const saved = await page.request.get(new URL(href ?? '', page.url()).toString());

  expect(saved.headers()['content-disposition']).toBe(
    `attachment; filename="receipt-${number}.html"`,
  );
  expect(saved.headers()['content-security-policy']).toMatch(/^sandbox;/);
  await shown.close();
});

const displayMnt = (value: number) =>
  '₮' + (value / 100).toLocaleString('en', { maximumFractionDigits: 2 });

const expectTravellerRefund = async (
  page: Page,
  {
    amount,
    remaining,
    theme,
    mongolianUrl,
  }: {
    amount: number;
    remaining: number;
    theme: string;
    mongolianUrl: string;
  },
) => {
  await page.reload();
  await expect(page.getByText('Refunded', { exact: true })).toBeVisible();
  await expect(page.getByText('Refund due to you')).toBeVisible();

  await expect(page.getByRole('definition').filter({ hasText: displayMnt(amount) })).toBeVisible();
  await expect(
    page.getByRole('definition').filter({ hasText: displayMnt(remaining) }),
  ).toBeVisible();
  await page.screenshot({ path: resolve(OUT, `refund-traveller-${theme}.png`), fullPage: true });
  await page.goto(mongolianUrl);
  await expect(page.getByText('Буцаасан', { exact: true })).toBeVisible();
  await expect(page.getByText('Танд буцаах дүн', { exact: true })).toBeVisible();
};

const refundFromDesk = async (
  desk: Page,
  { cap, amount, theme }: { cap: number; amount: number; theme: string },
) => {
  await desk.getByRole('tab', { name: 'Payments' }).click();
  await desk.getByRole('button', { name: 'Refund', exact: true }).click();

  const proposed = desk.getByLabel('Proposed refund amount');

  await expect(proposed).toHaveValue((cap / 100).toFixed(2));
  await expect(desk.getByText('Authorized by cancellation policy')).toBeVisible();
  await proposed.fill((amount / 100).toFixed(2));
  await desk.getByLabel('Reason').fill('Synthetic partial cancellation refund');
  await desk.screenshot({ path: resolve(OUT, `refund-staff-form-${theme}.png`) });
  await desk.getByRole('button', { name: 'Review refund' }).click();

  const confirm = desk
    .getByRole('alertdialog')
    .or(desk.getByRole('dialog', { name: /Refund .* payment provider/ }));

  await expect(confirm.getByText(/through the payment provider/)).toBeVisible();
  await desk.screenshot({ path: resolve(OUT, `refund-staff-${theme}.png`) });
  await confirm.getByRole('button', { name: 'Refund', exact: true }).click();
  await expect(proposed).toHaveCount(0);
  await expect(desk.getByText(/Refunds completed/)).toBeVisible();
};

test('C: the traveller asks to cancel, the office approves, and the booking and refund follow', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);

  const theme = test.info().project.name;

  const { gobi, number, staff, id } = await bookedTraveller(page, 'pc', theme === 'dark' ? 15 : 14);

  await payOnline(page, staff, id);
  // Paid once TMS hears it from core: then the refund has something to return.
  await expect
    .poll(async () => (await staff.tms.bookings.get({ id })).toPay, { timeout: 30_000 })
    .toBe(0);
  await page.reload();

  await page.getByRole('link', { name: 'Request cancellation' }).click();
  await expect(page.getByRole('heading', { name: 'Cancellation policy' })).toBeVisible();
  await expect(page.getByText(/Cancelled today, about ₮/)).toBeVisible();
  await page.getByLabel('Why are you cancelling?').fill('Our plans changed');
  await page.getByRole('button', { name: 'Send the request' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/account/bookings/${number}$`));
  await expect(page.getByText('Cancellation requested')).toBeVisible();
  // Asking cancelled nothing.
  expect((await staff.tms.bookings.get({ id })).status).toBe('confirmed');

  const officeContext = await officeBrowser(browser);
  const desk = await officeContext.newPage();

  await desk.goto(`/tms/bookings/${id}`);
  await expect(desk.getByText('Our plans changed')).toBeVisible({ timeout: 30_000 });
  await desk.getByRole('button', { name: 'Approve and cancel' }).click();
  await expect(desk.getByText(/^Cancelled, .+ to refund$/)).toBeVisible();
  const before = await staff.tms.bookings.get({ id });
  const cap = Math.round(before.paidAmount / 2);
  const amount = Math.floor(cap / 3);

  expect(before).toMatchObject({ status: 'cancelled', refundDue: cap });

  await page.reload();
  await expect(page.getByText('Cancelled at your request')).toBeVisible();
  await expect(page.getByText('Refund due to you')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Request cancellation' })).toHaveCount(0);

  await refundFromDesk(desk, { cap, amount, theme });

  const after = await staff.tms.bookings.get({ id });

  expect(after).toMatchObject({
    id: before.id,
    number: before.number,
    passengers: before.passengers,
    paidAmount: before.paidAmount,
    refundedAmount: amount,
    refundDue: cap - amount,
    payments: before.payments.map((payment) => ({
      id: payment.id,
      invoiceId: payment.invoiceId,
      paidAmount: payment.paidAmount,
      refundedAmount: amount,
    })),
  });
  const [paid] = before.payments;

  expect(await staff.core.payments.getInvoice({ id: paid?.invoiceId ?? '' })).toMatchObject({
    id: paid?.invoiceId,
    paidAmount: paid?.paidAmount,
    refundedAmount: amount,
    status: 'paid',
  });
  await officeContext.close();

  await expectTravellerRefund(page, {
    amount,
    remaining: cap - amount,
    theme,
    mongolianUrl: at(gobi, `/mn/account/bookings/${number}`),
  });
});

test('D: the traveller keeps traveller details up to date; private ones never come back', async ({
  page,
}) => {
  const problems = watch(page);
  const { staff, id } = await bookedTraveller(page, 'pd');

  await page.getByRole('link', { name: 'Traveller details' }).click();

  const traveller = page.getByRole('group', { name: /^Traveller 1/ });

  // A birth date still to come, or a document that lapses before the trip, isn't sent.
  await traveller.getByLabel('Date of birth').fill('2999-01-01');
  await traveller.getByLabel('Document expiry').fill('2020-01-01');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(traveller.getByLabel('Date of birth')).toHaveJSProperty('validity.valid', false);
  await expect(traveller.getByLabel('Document expiry')).toHaveJSProperty('validity.valid', false);
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
  await traveller.getByLabel('Document expiry').fill('');
  await traveller.getByLabel('Last name').fill('Updated');
  await traveller.getByLabel('Nationality').fill('Mongolian');
  await traveller.getByLabel('Passport or ID number').fill('E7654321');
  await traveller.getByLabel('Date of birth').fill('1990-05-04');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(traveller.getByLabel('Last name')).toHaveValue('Updated');
  await expect(traveller.getByLabel('Nationality')).toHaveValue('Mongolian');
  await expect(traveller.getByLabel('Passport or ID number')).toHaveValue('');
  await expect(traveller.getByText('On file. Type a new one to replace it.').first()).toBeVisible();
  expect(await page.content()).not.toContain('E7654321');

  const { passengers } = await staff.tms.bookings.get({ id });

  expect(passengers.map((row) => [row.lastName, row.documentNumber])).toEqual([
    ['Updated', 'E7654321'],
  ]);
  expect(problems).toEqual([]);
});

test('E: another company’s traveller, or another traveller, opens none of it', async ({
  page,
  browser,
}) => {
  const { steppe } = seeded();
  const { number } = await bookedTraveller(page, 'pe');

  const paths = ['', '/cancel', '/travellers'].map(
    (path) => `/en/account/bookings/${number}${path}`,
  );

  // Signed in on Gobi only: Steppe's site asks to sign in.
  await page.goto(at(steppe, paths[0] ?? ''));
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);

  // Signed in on Steppe, and as another of Gobi's travellers: not theirs.
  await signUp(page, steppe, { address: newAddress('pe-steppe'), firstName: 'Tuya' });

  const stranger = await browser.newContext({ extraHTTPHeaders: visitor() });
  const other = await stranger.newPage();

  await signUp(other, seeded().gobi, { address: newAddress('pe-gobi'), firstName: 'Khulan' });

  for (const [who, company] of [
    [page, steppe],
    [other, seeded().gobi],
  ] as const) {
    for (const path of paths) {
      await who.goto(at(company, path));
      await expect(
        who.getByRole('heading', { name: 'This booking isn’t in your account' }),
      ).toBeVisible();
    }

    const receipt = await who.request.get(
      at(company, `${paths[0] ?? ''}/receipts/00000000-0000-4000-8000-000000000000`),
    );

    expect(receipt.status()).toBe(404);
  }

  await stranger.close();
});

for (const width of [320, 390, 768, 1280]) {
  test(`booking management fits ${width} px in Mongolian, and passes axe on every page`, async ({
    page,
  }) => {
    test.setTimeout(120_000);

    const problems = watch(page);

    await page.setViewportSize({ width, height: 900 });

    const { gobi, number, staff, id } = await bookedTraveller(page, `w${width}`);

    await payOnline(page, staff, id);
    await expect
      .poll(async () => (await staff.tms.bookings.get({ id })).toPay, { timeout: 30_000 })
      .toBe(0);

    const base = `/mn/account/bookings/${number}`;

    for (const [path, heading] of [
      [base, 'Хөвсгөл нуурын аялал'],
      [`${base}/travellers`, 'Аялагчдын мэдээлэл'],
      [`${base}/cancel`, 'Цуцлах хүсэлт гаргах'],
    ] as const) {
      await page.goto(at(gobi, path));
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await noSideScroll(page);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((found) => found.impact === 'serious' || found.impact === 'critical'),
        path,
      ).toEqual([]);
      await page.screenshot({
        path: resolve(
          OUT,
          `manage-${width}${path.replace(base, '') || '-booking'}-${test.info().project.name}.png`
            .replaceAll('/', '-')
            .replace('manage-', 'manage-'),
        ),
        fullPage: true,
      });
    }

    expect(problems).toEqual([]);
  });
}
