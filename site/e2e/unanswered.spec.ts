import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { at, seeded, tourOf } from './helpers.ts';
import { bookingsOn, office, openDate } from './staff.ts';
import { add, contact, name, visitor } from './steps.ts';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

// A checkout step whose answer never reaches the browser: the site and TMS act, then the
// connection drops. The page keeps what the visitor chose and typed, and trying again holds or
// books nothing twice.

const Step = z.object({ intent: z.string() });

const intentOf = (body: string | null) => {
  try {
    return Step.safeParse(JSON.parse(body ?? '')).data?.intent;
  } catch {
    return undefined;
  }
};

/**
 * The first `intent` step reaches the site, which acts on it; then its answer and the cookie it
 * set are dropped, as if the visitor's connection failed on the way back.
 */
const loseAnswer = async (page: Page, context: BrowserContext, intent: string) => {
  let lost = false;

  await page.route(
    (url) => url.pathname.endsWith('.data'),
    async (route) => {
      const request = route.request();

      if (lost || request.method() !== 'POST' || intentOf(request.postData()) !== intent) {
        await route.fallback();

        return;
      }

      lost = true;

      const cookies = await context.cookies();

      await route.fetch();
      await context.clearCookies();
      await context.addCookies(cookies);
      await route.abort('failed');
    },
  );
};

const unreached = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'We couldn’t reach the booking system' });

test('a hold whose answer is lost keeps the group, and trying again holds the same seats', async ({
  page,
  context,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);
  const adults = page.getByRole('group', { name: 'Adults', exact: true }).getByRole('status');

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await add(page, 'Adults', 2);
  await loseAnswer(page, context, 'hold');
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();

  // The checkout stays, inside the site, with the three travellers chosen.
  await expect(unreached(page)).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(adults).toHaveText('3');
  // TMS held the seats; only the answer was lost.
  expect((await staff.tms.departures.get({ id: date.id })).heldSeats).toBe(3);

  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await expect(page.getByText('3 seats held for you')).toBeVisible();
  await expect(unreached(page)).toHaveCount(0);
  expect((await staff.tms.departures.get({ id: date.id })).heldSeats).toBe(3);
});

test('a booking whose answer is lost keeps the details, and trying again makes one booking', async ({
  page,
  context,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await add(page, 'Adults', 1);
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  await name(page, 2);
  await contact(page);
  await loseAnswer(page, context, 'book');

  const confirm = page.getByRole('button', { name: 'Confirm the booking' });

  await confirm.click();
  await expect(unreached(page)).toBeVisible();
  // The review stays, with what was typed, ready to try again.
  await expect(page.getByText('Booker Synthetic')).toBeVisible();
  await expect(confirm).toBeEnabled();
  expect(await bookingsOn(staff, date.id)).toHaveLength(1);

  await confirm.click();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  const booked = await bookingsOn(staff, date.id);

  expect(booked).toHaveLength(1);
  expect(booked[0]?.status).toBe('confirmed');
  expect((await staff.tms.departures.get({ id: date.id })).heldSeats).toBe(0);
});

test('a booking whose answer is lost opens after a reload, and books nothing again', async ({
  page,
  context,
  browser,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);
  const checkout = at(gobi, `/en/book/${date.id}`);

  await page.goto(checkout);
  await add(page, 'Adults', 1);
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await expect(page.getByText('2 seats held for you')).toBeVisible();
  await name(page, 2);
  await contact(page);
  await loseAnswer(page, context, 'book');
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  await expect(unreached(page)).toBeVisible();

  // A full reload finds the seats booked, not gone, and offers the booking made.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your booking went through' })).toBeVisible();
  await expect(page.getByText('nothing is booked again')).toBeVisible();

  // Another browser on the same checkout sees none of it.
  const other = await browser.newContext({ extraHTTPHeaders: visitor() });
  const stranger = await other.newPage();

  await stranger.goto(checkout);
  await expect(stranger.getByRole('button', { name: 'Hold seats and continue' })).toBeVisible();
  await expect(stranger.getByText('Your booking went through')).toHaveCount(0);
  await other.close();

  await page.getByRole('button', { name: 'Show my booking' }).click();
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();
  await expect(page.getByText('Traveller2 Synthetic')).toBeVisible();

  const booked = await bookingsOn(staff, date.id);

  expect(booked).toHaveLength(1);
  expect(booked[0]?.status).toBe('confirmed');
  await expect(page).toHaveURL(new RegExp(`/en/bookings/${booked[0]?.number}$`));
  expect((await staff.tms.departures.get({ id: date.id })).heldSeats).toBe(0);
});

test('a page whose request fails says so in the visitor’s language, and trying again loads it', async ({
  page,
}) => {
  const { gobi } = seeded();
  const lake = tourOf(gobi, 'lake');
  const again = page.getByRole('link', { name: 'Дахин оролдох' });

  await page.goto(at(gobi, '/mn/tours'));
  await page.route(
    (url) => url.pathname === `/mn/tours/${lake.id}.data`,
    async (route) => route.abort('failed'),
  );
  await page.locator(`main a[href="/mn/tours/${lake.id}"]`).first().click();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Энэ хуудас нээгдсэнгүй' }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'mn');
  await expect(again).toHaveAttribute('href', `/mn/tours/${lake.id}`);

  // Trying again loads the page afresh, once the connection is back.
  await page.unrouteAll();
  await again.click();
  await expect(page.getByRole('heading', { level: 1, name: lake.mn })).toBeVisible();
  await expect(page.getByRole('banner')).toBeVisible();
});
