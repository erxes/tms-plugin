import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { z } from 'zod';
import { vaultFor } from '../server/vault.ts';
import { at, seeded, tourOf } from './helpers.ts';
import { office, openDate } from './staff.ts';
import { contact, name } from './steps.ts';
import { COOKIE_SECRET_FILE, MAIL_LOG, type SeededCompany } from './stack.ts';

// Travellers signing up and in on the real stack: core emails each code to the isolated stack's
// test mail catcher, whose log the tests read.

/** A fresh address: core sends an address at most a few codes an hour. */
export const newAddress = (tag: string) => `${tag}-${crypto.randomUUID()}@example.test`;

const codesTo = (address: string) =>
  [
    ...readFileSync(MAIL_LOG, 'utf8').matchAll(
      new RegExp(`To: ${address.replaceAll('.', '\\.')}'\\s+b'Subject: (\\d{6}) is your`, 'g'),
    ),
  ].map((match) => match[1] ?? '');

/** The newest code core emailed to `address` after `before` codes, waiting for it to arrive. */
const codeFor = async (address: string, before: number) => {
  await expect.poll(() => codesTo(address).length, { timeout: 15_000 }).toBeGreaterThan(before);

  return codesTo(address).at(-1) ?? '';
};

/** Asks for a code with the form's button, again while core says one was just sent. */
const askForCode = async (page: Page, button: string, address: string) => {
  const before = codesTo(address).length;

  await expect(async () => {
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByLabel('Code')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 45_000, intervals: [5000] });

  return codeFor(address, before);
};

/** Signs a new traveller up on the company's site, in English, and lands where `next` says. */
export const signUp = async (
  page: Page,
  company: SeededCompany,
  {
    address,
    firstName,
    next = '/en/account',
    beforeCode,
  }: {
    address: string;
    firstName: string;
    next?: string;
    /** What the traveller does on the code step before typing the right code. */
    beforeCode?: (code: string) => Promise<void>;
  },
) => {
  await page.goto(at(company, `/en/sign-up?${new URLSearchParams({ next })}`));
  await page.getByLabel('First name').fill(firstName);
  await page.getByRole('textbox', { name: 'Email' }).fill(address);

  const code = await askForCode(page, 'Send me a code', address);

  await beforeCode?.(code);
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Create my account' }).click();
  // Signed up: on to `next`. A refusal stays on the page, and says why.
  await expect(page).not.toHaveURL(/\/sign-up/, { timeout: 15_000 });
};

/** Signs a traveller in with a new code, from the sign-in page with `next`. */
export const signIn = async (
  page: Page,
  company: SeededCompany,
  address: string,
  next = '/en/account',
) => {
  await page.goto(at(company, `/en/sign-in?${new URLSearchParams({ next })}`));
  await page.getByRole('textbox', { name: 'Email' }).fill(address);

  const code = await askForCode(page, 'Send me a code', address);

  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 15_000 });
};

const Session = z.object({ refreshToken: z.string(), expiresAt: z.number() }).loose();

/**
 * The browser's session cookie for the company, opened with this run's secret; `age` rewrites it
 * as if its access token had lapsed, so the next page must renew it at core.
 */
export const sessionCookie = async (context: BrowserContext, company: SeededCompany) => {
  const vault = vaultFor(readFileSync(COOKIE_SECRET_FILE, 'utf8'), company.id);

  const cookie = (await context.cookies(at(company, '/'))).find(
    (one) => one.name === 'tms_session',
  );

  const session = cookie ? (Session.safeParse(vault.open(cookie.value)).data ?? null) : null;

  return {
    session,
    age: async () => {
      if (!cookie || !session) throw new Error('No session to age');

      await context.addCookies([
        { ...cookie, value: vault.seal({ ...session, expiresAt: Date.now() - 1000 }) },
      ]);
    },
  };
};

/** Books a new date of the lake tour as the page's visitor, from the date's own checkout. */
export const book = async (page: Page, email: string, daysAhead?: number) => {
  const { gobi } = seeded();
  const date = await openDate(await office(gobi), tourOf(gobi, 'lake').id, 8, daysAhead);

  await page.goto(at(gobi, `/en/book/${date.id}`));
  await page.getByRole('button', { name: 'Hold seats and continue' }).click();
  await name(page, 1);
  await contact(page, email);
  await page.getByRole('button', { name: 'Confirm the booking' }).click();
  // A guest's booking opens in this browser; a signed-in traveller's in their account.
  await expect(page).toHaveURL(/\/en\/(account\/)?bookings\/[\w-]+$/);

  return date;
};
