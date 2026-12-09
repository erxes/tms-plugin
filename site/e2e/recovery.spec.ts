import { expect, type Page, test } from '@playwright/test';
import type { Client } from '@tms/api';
import { book, newAddress, signIn, signUp } from './accounts.ts';
import { at, seeded } from './helpers.ts';
import { bookingsOn, office } from './staff.ts';
import { officeBrowser } from './staffWeb.ts';
import { visitor } from './steps.ts';

const recoveredWith = async (page: Page, code: string, open = true) => {
  if (open) await page.getByText('Recover a booking with an office code', { exact: true }).click();
  await page.getByLabel('Booking recovery code').fill(code);
  await page.getByRole('button', { name: 'Add booking', exact: true }).click();
};

const screenshot = (page: Page, title: string) =>
  page.screenshot({ animations: 'disabled', path: test.info().outputPath(`${title}.png`) });

type Payments = Awaited<ReturnType<Client['bookings']['get']>>['payments'];

const paymentValues = (payments: Payments) =>
  // The payment sync can touch this timestamp independently of recovery.
  payments.map(({ updatedAt, ...payment }) => payment);

const revokeInOffice = async (
  staff: Page,
  original: Page,
  tms: Awaited<ReturnType<typeof office>>['tms'],
  id: string,
) => {
  await staff.goto(`/tms/bookings/${id}`);
  await staff.getByRole('button', { name: 'More actions' }).click();
  await staff.getByRole('menuitem', { name: 'Recover online booking access' }).click();
  await expect(staff.getByText('Guest access is active on the original browser.')).toBeVisible();
  await expect(staff.getByRole('button', { name: 'Issue recovery code' })).toHaveCount(0);
  expect(await tms.bookings.guestAccess({ id })).toMatchObject({
    state: 'active',
  });

  const dialog = staff.getByRole('alertdialog');

  await staff.getByRole('button', { name: 'Revoke guest access', exact: true }).click();
  await expect(dialog.getByText(/The original browser will lose guest access/)).toBeVisible();
  await screenshot(staff, 'staff-confirm-revocation');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await original.reload();
  await expect(original.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  await staff.getByRole('button', { name: 'Revoke guest access', exact: true }).click();
  await dialog.getByRole('button', { name: 'Revoke guest access', exact: true }).click();
  await expect(staff.getByText(/Office recovery can proceed/)).toBeVisible();
  await expect(staff.getByText(/Guest access was revoked/)).toBeVisible();
};

const lostOnOriginal = async (
  original: Page,
  gobi: ReturnType<typeof seeded>['gobi'],
  number: string,
) => {
  expect((await original.reload())?.status()).toBe(404);
  await expect(original.getByText('This booking can’t open in this browser')).toBeVisible();
  await expect(original.getByText(number, { exact: true })).toHaveCount(0);
  await screenshot(original, 'traveller-lost-en');
  expect((await original.goto(at(gobi, `/mn/bookings/${number}`)))?.status()).toBe(404);
  await expect(original.getByText(/Зочны хандалт захиалга хийсэн хөтөч дээр/)).toBeVisible();
  await screenshot(original, 'traveller-lost-mn');
};

const issueFor = async (staff: Page, name: string) => {
  await staff.getByRole('group', { name: 'Verified portal account' }).getByRole('button').click();
  await staff.getByRole('combobox').last().fill(name);
  await staff.getByRole('option', { name: new RegExp(name) }).click();
  await expect(staff.getByText(/^Account on /)).toBeVisible();
  await staff.getByLabel('Verification case reference').fill('E2E-CROSS-DEVICE');
  await staff.getByRole('button', { name: 'Issue recovery code' }).click();

  const issued = staff.getByRole('status').filter({ hasText: /^trk_[\w-]{43}$/ });

  await expect(issued).toHaveCount(0);
  await staff
    .getByRole('checkbox', { name: 'I verified this traveller, booking and portal account.' })
    .check();
  await screenshot(staff, 'staff-verified-account');
  await staff.getByRole('button', { name: 'Issue recovery code' }).click();
  await expect(issued).toBeVisible();

  return issued.innerText();
};

const recoverOnSecondDevice = async (
  device: Page,
  gobi: ReturnType<typeof seeded>['gobi'],
  address: string,
  number: string,
  code: string,
) => {
  await signIn(device, gobi, address);
  await expect(device.getByRole('link', { name: new RegExp(number) })).toHaveCount(0);
  await device.goto(at(gobi, '/mn/account'));
  await device.getByText('Компанийн кодоор захиалга сэргээх', { exact: true }).click();
  await expect(device.getByLabel('Захиалга сэргээх код')).toBeVisible();
  await screenshot(device, 'traveller-code-mn');
  await device.goto(at(gobi, '/en/account'));
  await device.getByText('Recover a booking with an office code', { exact: true }).click();
  await expect(device.getByLabel('Booking recovery code')).toBeVisible();
  await screenshot(device, 'traveller-code-en');

  await recoveredWith(device, code, false);
  await expect(device.getByText(`Added to your account: ${number}`)).toBeVisible();
  await expect(device.getByRole('link', { name: new RegExp(number) })).toBeVisible();
  await device.goto(at(gobi, '/en/account'));
  await recoveredWith(device, code);
  await expect(device.getByRole('alert')).toHaveText(/expired or does not match this account/);
  await expect(device.getByRole('link', { name: new RegExp(number) })).toHaveCount(1);
};

test('a guest recovers the same booking on another device after staff revoke browser access', async ({
  page: original,
  browser,
  colorScheme,
}) => {
  test.setTimeout(120_000);

  const { gobi } = seeded();
  const address = newAddress('cross-device');
  const name = `Recovery ${crypto.randomUUID().slice(0, 8)}`;
  const setup = await browser.newPage({ extraHTTPHeaders: visitor() });

  try {
    await signUp(setup, gobi, { address, firstName: name });
  } finally {
    await setup.close();
  }

  await original.context().setExtraHTTPHeaders(visitor());
  const departure = await book(original, address);
  const url = original.url();

  await expect(original.getByRole('heading', { name: 'Your booking is made' })).toBeVisible();

  const officeApi = await office(gobi);
  const [booking] = await bookingsOn(officeApi, departure.id);

  if (!booking) throw new Error('The office could not find the test booking');
  expect(url).toContain(booking.number);

  const payment = await officeApi.tms.payments.record({
    bookingId: booking.id,
    amount: 1000,
    note: 'Test deposit',
  });

  const {
    updatedAt,
    ownerCustomerId: beforeOwner,
    ...before
  } = await officeApi.tms.bookings.get({ id: booking.id });

  const invoice = await officeApi.core.payments.getInvoice({ id: payment.invoiceId });

  expect(updatedAt).toBeTruthy();
  expect(beforeOwner).toBeNull();
  expect(before.passengers).toHaveLength(1);
  expect(before.payments).toHaveLength(1);

  const officeContext = await officeBrowser(browser);
  const staff = await officeContext.newPage();
  const device = await browser.newPage({ colorScheme, extraHTTPHeaders: visitor() });
  const other = await browser.newPage({ colorScheme, extraHTTPHeaders: visitor() });

  try {
    await revokeInOffice(staff, original, officeApi.tms, booking.id);
    await lostOnOriginal(original, gobi, booking.number);

    const code = await issueFor(staff, name);

    await signUp(other, gobi, {
      address: newAddress('wrong-account'),
      firstName: 'Other traveller',
    });
    await recoveredWith(other, code);
    await expect(other.getByRole('alert')).toHaveText(/expired or does not match this account/);
    await expect(other.getByRole('link', { name: new RegExp(booking.number) })).toHaveCount(0);

    await recoverOnSecondDevice(device, gobi, address, booking.number, code);

    const {
      updatedAt: afterUpdate,
      ownerCustomerId,
      ...after
    } = await officeApi.tms.bookings.get({ id: booking.id });

    expect(afterUpdate >= updatedAt).toBe(true);
    expect(ownerCustomerId).toBe(before.customerId);
    expect(ownerCustomerId).toBeTruthy();
    expect({ ...after, payments: paymentValues(after.payments) }).toEqual({
      ...before,
      payments: paymentValues(before.payments),
    });
    expect(await officeApi.core.payments.getInvoice({ id: payment.invoiceId })).toEqual(invoice);
    expect(await bookingsOn(officeApi, departure.id)).toHaveLength(1);
  } finally {
    await Promise.all([officeContext.close(), device.close(), other.close()]);
  }
});
