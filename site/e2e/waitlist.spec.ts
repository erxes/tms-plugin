import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { newAddress, signUp } from './accounts.ts';
import { at, noSideScroll, seeded, tourOf, watch } from './helpers.ts';
import { office, openDate } from './staff.ts';
import { visitor } from './steps.ts';

// The page a waitlist offer's message links to (`/me/waitlist/{id}` on the site), on the real
// stack: the office puts a signed-up traveller in line for a full date, a cancellation offers them
// the seat, and they book it from the link. Only they see their place; the office's rules decide.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

/** A date of one seat, booked full by the office, and the traveller in line for it. */
const inLine = async (address: string) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const date = await openDate(staff, tourOf(gobi, 'lake').id, 1);

  const taken = await staff.tms.bookings.create({
    departureId: date.id,
    passengers: [{ firstName: 'Office' }],
  });

  await staff.tms.bookings.confirm({ id: taken.id });

  const entry = await staff.tms.waitlist.add({
    departureId: date.id,
    channelId: gobi.channelId,
    contactName: 'Saraa Bat',
    contactEmail: address,
    seats: 1,
  });

  const statusOf = async () =>
    (await staff.tms.waitlist.list({ departureId: date.id })).find((row) => row.id === entry.id)
      ?.status;

  return { gobi, staff, date, taken, entry, statusOf };
};

test('A: the offer link opens the traveller’s place, then books the seat it holds, once', async ({
  page,
}) => {
  const address = newAddress('wait-a');
  const problems = watch(page);

  await signUp(page, seeded().gobi, { address, firstName: 'Saraa' });

  const { gobi, staff, date, taken, entry, statusOf } = await inLine(address);

  // In line: the page says no seat is held, and offers nothing to book.
  await page.goto(at(gobi, `/me/waitlist/${entry.id}`));
  await expect(page).toHaveURL(new RegExp(`/en/account/waitlist/${entry.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Waitlist' })).toBeVisible();
  await expect(page.getByText(/You are number 1 on the waitlist\. No seat is held/u)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Book these seats' })).toHaveCount(0);

  // A cancellation frees the seat, and TMS offers it to the first in line, held.
  await staff.tms.bookings.cancel({ id: taken.id, reason: 'Changed plans' });
  await expect.poll(statusOf, { timeout: 30_000 }).toBe('offered');
  await page.reload();
  await expect(
    page.getByText(/1 seat is held for you until .+\. Book it before then\./u),
  ).toBeVisible();
  await expect(page.getByLabel('First name')).toHaveValue('Saraa');

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

  expect(
    axe.violations.filter((one) => one.impact === 'serious' || one.impact === 'critical'),
  ).toEqual([]);

  await page.getByRole('button', { name: 'Book these seats' }).click();
  await expect(page).toHaveURL(/\/en\/account\/bookings\/[\w-]+$/);

  const number = page.url().split('/').at(-1) ?? '';
  const after = await staff.tms.departures.get({ id: date.id });

  expect({
    confirmed: after.confirmedSeats,
    held: after.heldSeats,
    free: after.availableSeats,
  }).toEqual({
    confirmed: 1,
    held: 0,
    free: 0,
  });
  expect(await statusOf()).toBe('converted');

  // Back on the link: booked, with the booking; nothing more to take.
  await page.goto(at(gobi, `/me/waitlist/${entry.id}`));
  await expect(page.getByText('You booked this offer.')).toBeVisible();
  await expect(page.getByRole('link', { name: `Open booking ${number}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Book these seats' })).toHaveCount(0);

  const booked = (await staff.tms.bookings.list({ departureId: date.id, limit: 50 })).items;

  expect(booked.filter((row) => row.status !== 'cancelled').map((row) => row.number)).toEqual([
    number,
  ]);
  expect(problems).toEqual([]);
});

test('B: another traveller, a signed-out visitor and a withdrawn offer get no seat', async ({
  page,
  browser,
}) => {
  const owner = newAddress('wait-b');

  await signUp(page, seeded().gobi, { address: owner, firstName: 'Bold' });

  const { gobi, staff, date, taken, entry, statusOf } = await inLine(owner);

  await staff.tms.bookings.cancel({ id: taken.id, reason: 'Changed plans' });
  await expect.poll(statusOf, { timeout: 30_000 }).toBe('offered');

  // Signed out, the link asks to sign in first and comes back to the offer.
  const outsider = await browser.newContext({ extraHTTPHeaders: visitor() });
  const signedOut = await outsider.newPage();

  await signedOut.goto(at(gobi, `/me/waitlist/${entry.id}`));
  await expect(signedOut).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Faccount%2Fwaitlist%2F/u);

  // Another traveller's account: not found, as no offer at all is, and nothing to book.
  await signUp(signedOut, gobi, { address: newAddress('wait-other'), firstName: 'Other' });

  const answer = await signedOut.goto(at(gobi, `/en/account/waitlist/${entry.id}`));

  expect(answer?.status()).toBe(404);
  await expect(signedOut.getByText('This waitlist offer isn’t in your account')).toBeVisible();
  await expect(signedOut.getByRole('button', { name: 'Book these seats' })).toHaveCount(0);
  await outsider.close();

  // The owner opens the offer, then the office withdraws it: the press books nothing.
  await page.goto(at(gobi, `/me/waitlist/${entry.id}`));
  await expect(page.getByRole('button', { name: 'Book these seats' })).toBeVisible();
  await staff.tms.waitlist.remove({ id: entry.id });
  await page.getByRole('button', { name: 'Book these seats' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'This offer is no longer open. The seats went back on sale.',
  );

  const after = await staff.tms.departures.get({ id: date.id });

  expect({
    held: after.heldSeats,
    confirmed: after.confirmedSeats,
    free: after.availableSeats,
  }).toEqual({
    held: 0,
    confirmed: 0,
    free: 1,
  });
  await page.reload();
  await expect(page.getByText(/This waitlist place is closed/u)).toBeVisible();
});

test('C: in Mongolian, on a phone, the offer fits the screen', async ({ page }) => {
  const address = newAddress('wait-c');

  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, seeded().gobi, { address, firstName: 'Saraa' });

  const { gobi, staff, taken, entry, statusOf } = await inLine(address);

  await staff.tms.bookings.cancel({ id: taken.id, reason: 'Changed plans' });
  await expect.poll(statusOf, { timeout: 30_000 }).toBe('offered');
  await page.goto(at(gobi, `/mn/account/waitlist/${entry.id}`));
  await expect(page.getByRole('heading', { level: 1, name: 'Хүлээлгийн жагсаалт' })).toBeVisible();
  await expect(page.getByText(/Танд 1 суудлыг .+ хүртэл барьж байна/u)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Эдгээр суудлыг захиалах' })).toBeVisible();
  await noSideScroll(page);
});
