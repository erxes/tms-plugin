import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { book, newAddress, sessionCookie, signIn, signUp } from './accounts.ts';
import { at, noSideScroll, seeded, tourOf, watch } from './helpers.ts';
import { office, openDate } from './staff.ts';
import { CORE, LOG, MAIL_LOG, OUT } from './stack.ts';
import { visitor } from './steps.ts';

// Travellers' accounts on the real stack: core signs them in with emailed codes, TMS answers their
// `/me`, and the site keeps the session in its cookie. Each test is its own traveller.

const TOKENS = /\b(?:eyJ[\w-]{20,}|t[gr]k_[\w-]{20,})/;

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

test('A: signs up with an emailed code, and sees their account', async ({ page, context }) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const address = newAddress('a');

  await signUp(page, gobi, { address, firstName: 'Saraa' });
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Saraa' })).toBeVisible();
  await expect(page.getByText('No trips ahead yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Profile' }).click();
  await expect(page.getByText(address)).toBeVisible();
  await page.getByRole('link', { name: 'Account settings' }).click();
  await expect(page.getByText('This device')).toBeVisible();

  const cookies = await context.cookies();

  // The session is the server's: httpOnly, and no token in the page, its address or a cookie.
  expect(cookies.find((cookie) => cookie.name === 'tms_session')?.httpOnly).toBe(true);
  expect(JSON.stringify(cookies)).not.toMatch(TOKENS);
  expect(await page.content()).not.toMatch(TOKENS);
  expect(page.url()).not.toMatch(TOKENS);
  expect(problems).toEqual([]);
});

test('G: the sign-in pages offer only the ways the portal has on, and say where the code went', async ({
  page,
}) => {
  const { gobi, steppe } = seeded();
  const problems = watch(page);

  // Gobi's portal signs in by email or phone: the page offers both.
  await page.goto(at(gobi, '/en/sign-in'));
  await expect(
    page.getByText('We send a code to your email or phone: no password needed.'),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Phone' })).toHaveCount(1);

  // Steppe's, for this test, by email alone: phone isn't offered or mentioned.
  const staff = await office(steppe);
  const { portalId } = await staff.tms.channels.get({ id: steppe.channelId });
  const portal = await staff.core.portals.get({ id: portalId ?? '' });

  await staff.core.portals.update({ id: portal.id, phoneSignIn: false });

  try {
    for (const path of ['/en/sign-in', '/en/sign-up']) {
      await page.goto(at(steppe, path));
      await expect(page.getByRole('radio')).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
      await expect(page.getByRole('main').getByText(/phone/i)).toHaveCount(0);
    }

    await page.goto(at(steppe, '/en/sign-in'));
    await expect(page.getByText('We send a code to your email: no password needed.')).toBeVisible();

    // A sign-up's code always goes out; a sign-in's only to an account, which the page never tells.
    const address = newAddress('g');

    await page.goto(at(steppe, '/en/sign-up'));
    await page.getByLabel('First name').fill('Gerel');
    await page.getByRole('textbox', { name: 'Email' }).fill(address);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(
      page.getByText(`We sent a 6-digit code to ${address}. It works for 10 minutes.`),
    ).toBeVisible();

    const stranger = newAddress('nobody');

    await page.goto(at(steppe, '/en/sign-in'));
    await page.getByRole('textbox', { name: 'Email' }).fill(stranger);
    await page.getByRole('button', { name: 'Send me a code' }).click();
    await expect(
      page.getByText(`If ${stranger} belongs to an account here, we sent it a 6-digit code.`, {
        exact: false,
      }),
    ).toBeVisible();
  } finally {
    await staff.core.portals.update({ id: portal.id, phoneSignIn: portal.phoneSignIn });
  }

  // The site server never writes a code down: none of the six-digit codes core emailed is logged.
  const log = readFileSync(LOG, 'utf8');

  for (const code of readFileSync(MAIL_LOG, 'utf8').matchAll(/Subject: (\d{6}) is your/g)) {
    expect(log).not.toContain(code[1]);
  }

  expect(problems).toEqual([]);
});

test('B: signed in, a booking goes into the account, with its days', async ({ page }) => {
  const { gobi } = seeded();

  await signUp(page, gobi, { address: newAddress('b'), firstName: 'Bold' });
  await book(page, 'bold-contact@example.test');
  await expect(page).toHaveURL(/\/en\/account\/bookings\/[\w-]+$/);
  await expect(page.getByRole('heading', { name: 'Day by day' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pay with / })).toBeVisible();

  const number = page.url().split('/').at(-1) ?? '';

  await page.getByRole('link', { name: 'My bookings' }).first().click();
  await expect(page.getByText(number)).toBeVisible();
});

test('C: a guest booking joins the account only when the traveller adds it', async ({
  page,
  browser,
}) => {
  const { gobi } = seeded();
  const address = newAddress('c');

  // Booked as a guest, with the very email the account is made with.
  await book(page, address);
  await expect(page.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  const number = page.url().split('/').at(-1) ?? '';
  const jar = (await page.context().cookies()).find((cookie) => cookie.name === 'tms_checkout');

  await signUp(page, gobi, { address, firstName: 'Chimeg' });

  const claimable = page.getByRole('region', { name: 'Bookings made in this browser' });

  // The same email joins nothing by itself: the booking waits to be added.
  await expect(page.getByRole('link', { name: new RegExp(number) })).toHaveCount(0);
  await expect(claimable.getByText(number)).toBeVisible();
  await claimable.getByRole('button', { name: 'Add to my account' }).click();
  await expect(page.getByText(`Added to your account: ${number}`)).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(number) })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bookings made in this browser' })).toHaveCount(0);

  // Another traveller with a copy of this browser's cookie can't add it: its key has stopped.
  const other = await browser.newContext({ extraHTTPHeaders: visitor() });
  const stranger = await other.newPage();

  await other.addCookies([
    { ...(jar ?? { name: 'tms_checkout', value: '', domain: 'localhost', path: '/' }) },
  ]);
  await signUp(stranger, gobi, { address: newAddress('c2'), firstName: 'Dorj' });
  await stranger.getByRole('button', { name: 'Add to my account' }).click();
  await expect(stranger.getByText(/can’t be added any more/)).toBeVisible();
  await expect(stranger.getByRole('link', { name: new RegExp(number) })).toHaveCount(0);
  await other.close();
});

test('an office recovery code adds a legacy booking to its verified account', async ({ page }) => {
  const { gobi } = seeded();
  const address = newAddress('recovery');

  await signUp(page, gobi, { address, firstName: 'Verified traveller' });

  const staff = await office(gobi);
  const departure = await openDate(staff, tourOf(gobi, 'lake').id, 4);

  const booking = await staff.tms.bookings.create({
    channelId: gobi.channelId,
    departureId: departure.id,
    contactEmail: address,
    contactName: 'Verified traveller',
    passengers: [{ firstName: 'Verified traveller' }],
  });

  expect(booking.customerId).toBeTruthy();
  expect(booking.ownerCustomerId).toBeNull();
  await expect(page.getByText(booking.number, { exact: true })).toHaveCount(0);

  const { code } = await staff.tms.bookings.issueRecovery({
    id: booking.id,
    customerId: booking.customerId ?? '',
    verified: true,
    verificationReference: 'E2E-RECOVERY',
  });

  await page.getByText('Recover a booking with an office code', { exact: true }).click();
  await page.getByLabel('Booking recovery code').fill(code);
  await page.getByRole('button', { name: 'Add booking', exact: true }).click();
  await expect(page.getByText(`Added to your account: ${booking.number}`)).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(booking.number) })).toBeVisible();
  expect(page.url()).not.toMatch(TOKENS);
  expect(await page.content()).not.toMatch(TOKENS);
});

test('D: signed in on one company’s site, the other company’s stays signed out', async ({
  page,
  context,
}) => {
  const { gobi, steppe } = seeded();

  await signUp(page, gobi, { address: newAddress('d'), firstName: 'Gerel' });
  await expect(page.getByRole('banner').getByRole('link', { name: 'Gerel' })).toBeVisible();

  const session = (await context.cookies(at(gobi, '/'))).find(
    (cookie) => cookie.name === 'tms_session',
  );

  // Even with Gobi's session cookie carried over, Steppe's site opens nothing of it.
  await context.addCookies([
    { ...(session ?? { name: 'tms_session', value: '', path: '/' }), domain: '127.0.0.1' },
  ]);
  await page.goto(at(steppe, '/en/account'));
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('Gerel')).toHaveCount(0);
});

test('E: a lapsing session renews; one that ended asks to sign in, and the bookings are still there', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);

  const { gobi } = seeded();
  const address = newAddress('e');

  await signUp(page, gobi, { address, firstName: 'Enkh' });
  await book(page, address);

  const number = page.url().split('/').at(-1) ?? '';
  const first = await sessionCookie(context, gobi);

  // The access token lapses: the next page renews it at core, and the booking still opens.
  await first.age();
  await page.goto(at(gobi, '/en/account'));
  await expect(page.getByRole('link', { name: new RegExp(number) })).toBeVisible();

  const renewed = await sessionCookie(context, gobi);

  expect(renewed.session?.refreshToken).not.toBe(first.session?.refreshToken);
  expect(renewed.session?.expiresAt ?? 0).toBeGreaterThan(Date.now());

  // Core ends the session (signed out elsewhere): the site asks to sign in again.
  await fetch(`${CORE}/core/v1/portal/auth/sign-out`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-token': await portalToken(gobi.secretKey),
    },
    body: JSON.stringify({ refreshToken: renewed.session?.refreshToken }),
  });
  await renewed.age();
  await page.goto(at(gobi, '/en/account'));
  await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Faccount&ended=1$/);
  await expect(page.getByText('Your session ended. Sign in again to carry on.')).toBeVisible();
  await signIn(page, gobi, address);
  await expect(page.getByRole('link', { name: new RegExp(number) })).toBeVisible();
});

test('F: two site servers renewing one session at once both carry on, with the same tokens', async ({
  page,
  context,
}) => {
  const { gobi } = seeded();

  await signUp(page, gobi, { address: newAddress('f'), firstName: 'Dulmaa' });

  const { session } = await sessionCookie(context, gobi);
  const portal = await portalToken(gobi.secretKey);

  // What each server's renewal sends: core locks the session, and the second gets the first's answer.
  const renew = async (refreshToken: string) => {
    const answer = await fetch(`${CORE}/core/v1/portal/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-portal-token': portal },
      body: JSON.stringify({ refreshToken }),
    });

    expect(answer.status).toBe(200);

    return z.object({ refreshToken: z.string() }).parse(await answer.json()).refreshToken;
  };

  const [one, two] = await Promise.all([
    renew(session?.refreshToken ?? ''),
    renew(session?.refreshToken ?? ''),
  ]);

  expect(one).toBe(two);
  expect(one).not.toBe(session?.refreshToken);
  // The session goes on with the new token.
  expect(await renew(one)).not.toBe(one);
});

/** The portal's token for its secret key, as the site server trades it. */
const portalToken = async (key: string) => {
  const answer = await fetch(`${CORE}/core/v1/portal-auth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key }),
  });

  return z.object({ accessToken: z.string() }).parse(await answer.json()).accessToken;
};

/** No side scrolling and no serious or critical axe finding, with a picture of the page. */
const looks = async (page: Page, shot: string) => {
  await noSideScroll(page);

  const { violations } = await new AxeBuilder({ page }).analyze();

  expect(
    violations.filter((found) => found.impact === 'serious' || found.impact === 'critical'),
    shot,
  ).toEqual([]);
  await page.screenshot({
    path: resolve(OUT, `account-${shot}-${test.info().project.name}.png`),
    fullPage: true,
  });
};

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`the account fits ${width} px in Mongolian, and passes axe on every page`, async ({
    page,
  }) => {
    const { gobi } = seeded();
    const problems = watch(page);

    await page.setViewportSize({ width, height: 900 });
    await page.goto(at(gobi, '/mn/sign-in'));
    await expect(page.getByRole('heading', { level: 1, name: 'Нэвтрэх' })).toBeVisible();
    await looks(page, `${width}-sign-in`);
    await page.goto(at(gobi, '/mn/sign-up'));
    await looks(page, `${width}-sign-up`);
    await signUp(page, gobi, { address: newAddress(`w${width}`), firstName: 'Сараа' });
    await book(page, 'width@example.test');

    const number = page.url().split('/').at(-1) ?? '';

    for (const [path, heading] of [
      ['/mn/account', 'Миний захиалгууд'],
      [`/mn/account/bookings/${number}`, 'Хөвсгөл нуурын аялал'],
      ['/mn/account/profile', 'Хувийн мэдээлэл'],
      ['/mn/account/settings', 'Бүртгэлийн тохиргоо'],
    ] as const) {
      await page.goto(at(gobi, path));
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await looks(page, `${width}${path.replaceAll('/', '-')}`.replace(number, 'booking'));
    }

    // A booking's own page keeps My bookings marked; on a phone or tablet the menu is one row.
    const menu = page.getByRole('navigation', { name: 'Бүртгэл' });

    await page.goto(at(gobi, `/mn/account/bookings/${number}`));
    await expect(menu.getByRole('link', { name: 'Миний захиалгууд' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    if (width < 1024) expect((await menu.boundingBox())?.height).toBeLessThan(64);

    // On a phone the list's amount and its link share a row without running into each other.
    await page.goto(at(gobi, '/mn/account'));

    const card = page.getByRole('link', { name: new RegExp(number) });
    const amount = await card.getByText('₮', { exact: false }).first().boundingBox();
    const details = await card.getByText('Дэлгэрэнгүй').boundingBox();

    if (width < 640)
      expect((amount?.x ?? 0) + (amount?.width ?? 0)).toBeLessThanOrEqual(details?.x ?? 0);

    expect(problems).toEqual([]);
  });
}
