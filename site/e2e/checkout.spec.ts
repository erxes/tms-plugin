import { resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { type Browser, expect, test } from '@playwright/test';
import { at, noSideScroll, seeded, tourOf, watch } from './helpers.ts';
import { OUT, TEST_GATEWAY } from './stack.ts';
import { bookingsOn, office, openDate } from './staff.ts';
import { add, contact, name, visitor } from './steps.ts';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

// Booking and paying on the real isolated stack: core, TMS and the built site, each test on a date
// of its own. Payment goes through core's test gateway: the test plays the payer's bank.

const KEY = /tgk_[\w-]+/;

/** A new browser's checkout on `departureId`, held for `adults`. */
const holding = async (browser: Browser, host: string, path: string, adults: number) => {
  const context = await browser.newContext({ extraHTTPHeaders: visitor() });
  const page = await context.newPage();

  await page.goto(`http://${host}${path}`);
  await add(page, 'Adults', adults - 1);

  return { context, page };
};

test('A: a guest books once, however often they press, and the key never leaves the cookie', async ({
  page,
  context,
}) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const staff = await office(gobi);
  const lake = tourOf(gobi, 'lake');
  const date = await openDate(staff, lake.id, 8);

  const book = page.locator(`a[href="/en/book/${date.id}"]`);

  // The tour's dates are kept for 20 seconds, so a date opened a moment ago shows within that.
  await expect(async () => {
    await page.goto(at(gobi, `/en/tours/${lake.id}`));
    await expect(book).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await book.click();
  await expect(page.getByRole('heading', { level: 1, name: `Book ${lake.en}` })).toBeVisible();
  await add(page, 'Adults', 1);
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  await name(page, 2);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  // Back keeps what was typed.
  await expect(
    page.getByRole('group', { name: /^Traveller 1\b/ }).getByLabel('First name'),
  ).toHaveValue('Traveller1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await contact(page);
  await expect(page.getByText('₮9,000,000').first()).toBeVisible();
  // What booking agrees to, as the company published it: the tour's policy and its terms page.
  const rules = page.getByRole('region', { name: 'Cancellation and terms' });

  await expect(rules.getByText('30 days or more before the trip')).toBeVisible();
  await expect(rules.getByRole('link', { name: 'Terms (opens in a new tab)' })).toBeVisible();

  const confirm = page.getByRole('button', { name: 'Confirm the booking' });

  await confirm.dblclick();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/bookings\/[\w-]+$/);
  // The tour's name in the page's language, not the one the booking was stored in.
  await expect(page.getByRole('definition').filter({ hasText: lake.en })).toBeVisible();
  // A reload shows the same booking, from the cookie.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  const booked = await bookingsOn(staff, date.id);
  const cookies = await context.cookies();
  const jar = cookies.find((cookie) => cookie.name === 'tms_checkout');

  expect(booked).toHaveLength(1);
  expect(booked[0]?.status).toBe('confirmed');
  expect(jar?.httpOnly).toBe(true);
  expect(jar?.value).not.toMatch(KEY);
  expect(page.url()).not.toMatch(KEY);
  expect(await page.content()).not.toMatch(KEY);
  expect(await page.evaluate(() => document.cookie)).not.toContain('tms_checkout');
  expect(problems).toEqual([]);
});

test('F: a reload comes back to the contact typed, with the same seats held, and books once', async ({
  page,
  context,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await add(page, 'Adults', 1);
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await name(page, 2);
  await page.getByLabel('Your name').fill('Booker Synthetic');

  // Typing pauses, the page keeps the draft in the sealed cookie, then the browser reloads.
  const kept = page.waitForResponse(
    (answer) =>
      answer.request().method() === 'POST' &&
      (answer.request().postData() ?? '').includes('booker@example.test'),
  );

  await page.getByLabel('Email').fill('booker@example.test');
  await kept;
  await page.reload();

  await expect(page.getByLabel('Your name')).toHaveValue('Booker Synthetic');
  await expect(page.getByLabel('Email')).toHaveValue('booker@example.test');
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  expect((await staff.tms.departures.get({ id: date.id })).heldSeats).toBe(2);

  await page.getByLabel('Phone').fill('+97699000001');
  await page.getByRole('button', { name: 'Review the booking' }).click();
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();
  expect(await bookingsOn(staff, date.id)).toHaveLength(1);
  expect((await context.cookies()).find((cookie) => cookie.name === 'tms_checkout')?.httpOnly).toBe(
    true,
  );
});

test('B: pays through core’s test gateway, and shows paid only once core says so', async ({
  page,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const lake = tourOf(gobi, 'lake');
  const date = await openDate(staff, lake.id, 8);

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await name(page, 1);
  await contact(page);
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(page.getByText('Not paid yet')).toBeVisible();
  // Only what the company offers: its test gateway and its bank account.
  await expect(page.getByRole('button', { name: /^Pay with / })).toHaveCount(1);
  await page.getByRole('button', { name: 'Pay by bank transfer' }).click();
  await expect(page.getByText('5000000001')).toBeVisible();
  await expect(page.getByText('Not paid yet')).toBeVisible();
  await page.getByRole('button', { name: `Pay with ${TEST_GATEWAY}` }).click();
  await expect(page.getByText(/^Pay ₮[\d,]+$/)).toBeVisible();
  await page.reload();
  // The invoice is open, and nothing is paid until the gateway says so.
  await expect(page.getByText('Payment in progress')).toBeVisible();
  await page.getByRole('button', { name: `Pay with ${TEST_GATEWAY}` }).click();

  const [booking] = await bookingsOn(staff, date.id);
  const detail = await staff.tms.bookings.get({ id: booking?.id ?? '' });
  const invoices = detail.payments.filter((payment) => payment.status === 'pending');

  // Pressing again showed the same invoice: one is open.
  expect(invoices).toHaveLength(1);

  await staff.core.payments.payTestInvoice({ id: invoices[0]?.invoiceId ?? '' });
  await expect(page.getByText('Everything is paid.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();

  // The office sees the same payment, paid, and nothing left to pay.
  const paid = await staff.tms.bookings.get({ id: booking?.id ?? '' });

  expect(paid.toPay).toBe(0);
  expect(paid.payments).toEqual([
    expect.objectContaining({ status: 'paid', amount: detail.totalAmount }),
  ]);
});

test('C: two visitors after the last seats: one holds them, the other is told, nothing oversold', async ({
  browser,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 2);
  const path = `/en/book/${date.id}`;
  const first = await holding(browser, gobi.host, path, 2);
  const second = await holding(browser, gobi.host, path, 2);

  await Promise.all(
    [first, second].map(({ page }) =>
      page.getByRole('button', { name: 'Hold seats and continue' }).click(),
    ),
  );

  const held = [first, second].map(({ page }) => page.getByText('2 seats held for you'));
  const refused = [first, second].map(({ page }) => page.getByText('Not enough seats left'));

  await expect(async () => {
    const shown = await Promise.all([...held, ...refused].map(async (words) => words.isVisible()));

    expect(shown.filter(Boolean)).toHaveLength(2);
  }).toPass();

  expect(await Promise.all(held.map(async (words) => words.isVisible()))).toContain(true);
  expect(await Promise.all(refused.map(async (words) => words.isVisible()))).toContain(true);

  const left = await staff.tms.departures.get({ id: date.id });

  expect(left.availableSeats).toBe(0);
  await first.context.close();
  await second.context.close();
});

test('D: held seats expire, go back on sale, and the visitor holds them again', async ({
  page,
}) => {
  test.setTimeout(180_000);

  const { steppe } = seeded();
  const staff = await office(steppe);
  const trek = tourOf(steppe, 'trek');
  const date = await openDate(staff, trek.id, 2);

  await page.goto(at(steppe, `/en/book/${date.id}`));
  await add(page, 'Adults', 1);
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  expect((await staff.tms.departures.get({ id: date.id })).availableSeats).toBe(0);
  // Steppe holds seats for a minute; the page counts down and says when they are gone.
  await expect(page.getByText('Your seats are no longer held')).toBeVisible({ timeout: 90_000 });
  expect((await staff.tms.departures.get({ id: date.id })).availableSeats).toBe(2);
  await page.getByRole('button', { name: 'Hold the seats again' }).click();
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  // Steppe needs each traveller's last name and passport number before the trip.
  await name(page, 2, true);
  await contact(page);
  await expect(page.getByText('$2,598').first()).toBeVisible();
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();
  // Steppe offers no payment account and no bank transfer: none of Gobi's shows here.
  await expect(page.getByText('Paying online isn’t available')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pay / })).toHaveCount(0);
  expect(await bookingsOn(staff, date.id)).toHaveLength(1);
});

test('E: one company’s booking, date and cookie open nothing on another’s site', async ({
  page,
  context,
}) => {
  const { gobi, steppe } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);

  const elsewhere = await page.goto(at(steppe, `/en/book/${date.id}`));

  expect(elsewhere?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'This date is not on sale' })).toBeVisible();

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await name(page, 1);
  await contact(page);
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  const number = page.url().split('/').at(-1) ?? '';
  const jar = (await context.cookies()).find((cookie) => cookie.name === 'tms_checkout');

  // The same sealed cookie, carried to the other company's host, opens nothing there.
  await context.addCookies([
    { name: 'tms_checkout', value: jar?.value ?? '', domain: '127.0.0.1', path: '/' },
  ]);

  const stolen = await page.goto(at(steppe, `/en/bookings/${number}`));

  expect(stolen?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'This booking can’t open in this browser' }),
  ).toBeVisible();
  await page.goto(at(steppe, '/en/account'));
  await expect(page.getByText(number)).toHaveCount(0);
  await page.goto(at(gobi, '/en/account'));
  await expect(page.getByText(number)).toBeVisible();
});

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`the checkout fits ${width} px, in Mongolian too, and passes axe at every step`, async ({
    page,
  }) => {
    const { gobi } = seeded();
    const staff = await office(gobi);
    const lake = tourOf(gobi, 'lake');
    const date = await openDate(staff, lake.id, 8);

    const check = async () => {
      await noSideScroll(page);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((found) => found.impact === 'serious' || found.impact === 'critical'),
      ).toEqual([]);
    };

    await page.setViewportSize({ width, height: 900 });
    await page.goto(at(gobi, `/mn/book/${date.id}`));
    await expect(
      page.getByRole('heading', { level: 1, name: `${lake.mn} захиалах` }),
    ).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'Суудал түр барьж, үргэлжлүүлэх' }).click();
    await expect(page.getByText('Танд 1 суудал барьсан')).toBeVisible();
    await check();
    // Continuing with a name missing marks it and moves focus to it.
    await page.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
    await expect(page.getByLabel('Нэр', { exact: true })).toBeFocused();
    await page.getByLabel('Нэр', { exact: true }).fill('Аялагч');
    await page.getByRole('button', { name: 'Үргэлжлүүлэх' }).click();
    await check();
    await page.getByLabel('Таны нэр').fill('Захиалагч');
    await page.getByLabel('Имэйл').fill('booker@example.test');
    await page.getByLabel('Утас').fill('+97699000002');
    await page.getByRole('button', { name: 'Захиалгыг шалгах' }).click();
    await expect(page.getByText(/₮\s?9,000,000/).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Цуцлалт ба нөхцөл' })).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'Захиалгыг баталгаажуулах' }).click();
    await expect(page.getByRole('heading', { name: 'Таны захиалга хийгдлээ' })).toBeVisible();
    await check();
    await page.screenshot({
      path: resolve(OUT, `checkout-${width}-${test.info().project.name}.png`),
      fullPage: true,
    });
  });
}
