import type { Page } from '@playwright/test';

// The checkout's steps as a visitor takes them, for the specs that book.

/** A visitor's own address (TEST-NET-3), as the proxy in front of the site would pass it. */
export const visitor = () => ({
  'x-forwarded-for': `203.0.113.${1 + Math.floor(Math.random() * 250)}`,
});

/** Adds travellers with the step's + buttons, one press each. */
export const add = async (page: Page, kind: string, count: number) => {
  for (let press = 0; press < count; press += 1) {
    await page.getByRole('button', { name: `More: ${kind}` }).click();
  }
};

/** Names each traveller on step 2, with a passport number when the company asks for one. */
export const name = async (page: Page, count: number, passports = false) => {
  for (let place = 1; place <= count; place += 1) {
    const traveller = page.getByRole('group', { name: new RegExp(`^Traveller ${place}\\b`) });

    await traveller.getByLabel('First name').fill(`Traveller${place}`);
    await traveller.getByLabel('Last name').fill('Synthetic');

    if (passports) await traveller.getByLabel('Passport or ID number').fill(`E${1000 + place}`);
  }

  await page.getByRole('button', { name: 'Continue' }).click();
};

/** The person booking, then on to the review. */
export const contact = async (page: Page, email = 'booker@example.test') => {
  await page.getByLabel('Your name').fill('Booker Synthetic');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('+97699000001');
  await page.getByRole('button', { name: 'Review the booking' }).click();
};
