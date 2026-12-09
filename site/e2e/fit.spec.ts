import { expect, test } from '@playwright/test';
import { newAddress, signUp } from './accounts.ts';
import { at, seeded, watch } from './helpers.ts';
import { office } from './staff.ts';
import { visitor } from './steps.ts';

// A tailor-made trip, start to end: the office takes an enquiry from a new contact, quotes it,
// books the accepted quotation, and the traveller, once they prove the address with a code, sees
// the booking and what is left to pay in their account. Another traveller sees none of it.

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

const dayIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const PRICE = 2_400_000_00;

test('D: the office books a quoted private trip, and the traveller sees it and what to pay', async ({
  page,
  browser,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const address = newAddress('fit');
  const problems = watch(page);

  const enquiry = await staff.tms.enquiries.create({
    contactName: 'Saraa Bold',
    contactEmail: address,
    market: 'inbound',
    destinations: ['Gobi'],
    adults: 2,
  });

  const draft = await staff.tms.quotations.create({
    enquiryId: enquiry.id,
    label: 'Gobi private',
    currency: 'MNT',
  });

  await staff.tms.quotations.update({
    id: draft.id,
    validUntil: dayIn(30),
    days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Gobi day ${dayNumber}` })),
    customerNotes: 'Three days in the Gobi.',
  });
  await staff.tms.quotations.saveLines({
    id: draft.id,
    lines: [
      {
        kind: 'additional',
        description: 'Private trip',
        quantity: '1',
        unitCost: PRICE,
        currency: 'MNT',
        exchangeRate: '1',
      },
    ],
  });
  await staff.tms.quotations.issue({ id: draft.id });
  await staff.tms.quotations.accept({ id: draft.id });

  const booking = await staff.tms.quotations.convert({
    quotationId: draft.id,
    startDate: dayIn(60),
    travellers: [{ firstName: 'Saraa' }, {}],
  });

  // Another traveller's account shows none of it.
  const stranger = await browser.newContext({ extraHTTPHeaders: visitor() });
  const other = await stranger.newPage();

  await signUp(other, gobi, { address: newAddress('fit-other'), firstName: 'Bat' });
  await expect(other.getByText('No trips ahead yet.')).toBeVisible();
  await other.goto(at(gobi, `/en/account/bookings/${booking.number}`));
  await expect(other.getByText(booking.number)).toHaveCount(0);
  await stranger.close();

  // The traveller proves the address with a code: core finds the customer the office added.
  await signUp(page, gobi, { address, firstName: 'Saraa' });
  await page
    .getByRole('link', { name: new RegExp(booking.number) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/en/account/bookings/${booking.number}$`));
  await expect(page.getByText('Gobi day 1')).toBeVisible();
  await expect(page.getByText('Not paid yet').first()).toBeVisible();
  await expect(page.getByText('₮2,400,000').first()).toBeVisible();
  await page.getByRole('button', { name: 'Pay by bank transfer' }).click();
  await expect(page.getByText('5000000001')).toBeVisible();

  // The office records a deposit; the account shows it and the balance.
  await staff.tms.payments.record({ bookingId: booking.id, amount: 600_000_00, note: 'Deposit' });
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: 'Bank transfer' })).toBeVisible();
  await expect(page.getByText('₮1,800,000').first()).toBeVisible();
  expect(problems).toEqual([]);
});
