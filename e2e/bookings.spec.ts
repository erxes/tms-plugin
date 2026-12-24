import type { Client } from '@tms/api';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { act, openTab } from './records.ts';
import { inDays, openDeparture } from './tours.ts';

test('a member books two travellers on an open departure from the bookings page', async ({
  page,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const contact = `Цэцэг ${unique()}`;

  await page.goto('/tms/bookings');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).first().click();
  await page.getByRole('button', { name: /^Хуваарь/ }).click();
  await page.getByPlaceholder('Хайх').fill(departure.code);
  await page.getByRole('option', { name: new RegExp(departure.code) }).click();
  await page.getByRole('textbox', { name: 'Холбоо барих' }).fill(contact);
  // The contact travels unless unticked: passenger 1 asks for no second name.
  await expect(page.getByRole('checkbox', { name: 'Захиалагч өөрөө аялна' })).toBeChecked();
  await page.getByRole('button', { name: 'Аялагч нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).last().fill('Ариун');
  // The second traveller is a name on the booking only, not a customer, unless unticked.
  await expect(page.getByRole('checkbox', { name: 'Зөвхөн нэр бүртгэх' })).toBeChecked();
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  // The new booking opens in the panel.
  await openTab(page, 'Аялагчид');
  await expect(page.getByText('Аялагчид (2)')).toBeVisible();
  expect((await tms.bookings.list({ departureId: departure.id })).items).toMatchObject([
    { customerName: contact, status: 'on_hold' },
  ]);
  await expectAccessible(page);
  expect((await tms.departures.get({ id: departure.id })).heldSeats).toBe(2);

  const [booking] = (await tms.bookings.list({ departureId: departure.id })).items;
  const detail = await tms.bookings.get({ id: booking?.id ?? '' });

  expect(detail.passengers.map((row) => [row.firstName, row.travellerOnly])).toEqual([
    ['Цэцэг', false],
    ['Ариун', true],
  ]);
  // The contact and passenger 1 are one customer, never two.
  expect(detail.passengers[0]?.customerId).toBe(detail.customerId);
  expect(detail.passengers[1]?.customerId).toBeNull();
});

test('removing the contact’s row books only the traveller typed', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);
  const contact = `Цэцэг ${unique()}`;

  await page.goto('/tms/bookings');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).first().click();
  await page.getByRole('button', { name: /^Хуваарь/ }).click();
  await page.getByPlaceholder('Хайх').fill(departure.code);
  await page.getByRole('option', { name: new RegExp(departure.code) }).click();
  await page.getByRole('textbox', { name: 'Холбоо барих' }).fill(contact);
  await page.getByRole('button', { name: 'Аялагч нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).last().fill('Ариун');
  await page.getByRole('button', { name: 'Аялагч хасах' }).first().click();
  await expect(page.getByRole('checkbox', { name: 'Захиалагч өөрөө аялна' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.bookings.list({ departureId: departure.id })).items)
    .toMatchObject([{ customerName: contact }]);

  const [booking] = (await tms.bookings.list({ departureId: departure.id })).items;
  const { passengers } = await tms.bookings.get({ id: booking?.id ?? '' });

  expect(passengers.map((row) => [row.firstName, row.travellerOnly])).toEqual([['Ариун', true]]);
});

test('a member adds a traveller to a booking and removes one', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Дулмаа' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await openTab(page, 'Аялагчид');
  await page.getByRole('button', { name: 'Аялагч нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill('Тэмүүлэн');
  await page.getByRole('textbox', { name: 'Овог' }).fill('Баяр');
  await page.getByRole('button', { name: 'Аялагч нэмэх' }).last().click();

  await expect(page.getByText('Аялагчид (2)')).toBeVisible();
  await page
    .getByRole('row', { name: /Тэмүүлэн Баяр/ })
    .getByRole('button', { name: 'Хасах' })
    .click();
  await expect(page.getByText('Аялагчид (1)')).toBeVisible();
  expect((await tms.bookings.get({ id: booking.id })).passengers).toMatchObject([
    { firstName: 'Дулмаа' },
  ]);
});

test('a member moves a booking to another departure of the tour', async ({ page, tms }) => {
  const first = await openDeparture(tms, 4);

  const second = await tms.departures.create({
    tourId: first.tourId,
    startDate: inDays(45),
    capacity: 4,
  });

  await tms.departures.open({ id: second.id });

  const booking = await tms.bookings.create({
    departureId: first.id,
    passengers: [{ firstName: 'Мөнх' }],
  });

  await tms.bookings.confirm({ id: booking.id });
  await page.goto(`/tms/bookings/${booking.id}`);
  await act(page, 'Өөр хуваарь руу шилжүүлэх');
  await page.getByRole('button', { name: /^Хуваарь/ }).click();
  await page.getByRole('option', { name: new RegExp(second.code) }).click();
  await page.getByRole('button', { name: 'Шилжүүлэх' }).click();

  await expect
    .poll(async () => (await tms.bookings.get({ id: booking.id })).departureId)
    .toBe(second.id);
  expect((await tms.departures.get({ id: first.id })).confirmedSeats).toBe(0);
  expect((await tms.departures.get({ id: second.id })).confirmedSeats).toBe(1);
});

test('a member cancels a booking with a reason, then reinstates it', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Оюун' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await act(page, 'Захиалга цуцлах');
  await page.getByRole('textbox', { name: 'Шалтгаан' }).fill('Аялагч өвдсөн');
  await page.getByRole('button', { name: 'Захиалга цуцлах' }).last().click();

  // The status reads exactly this; the timeline keeps "Аяллын захиалга цуцлагдсан" as history.
  await expect(page.getByText('Цуцлагдсан', { exact: true }).first()).toBeVisible();
  expect((await tms.departures.get({ id: departure.id })).heldSeats).toBe(0);

  await act(page, 'Сэргээх');
  await expect
    .poll(async () => (await tms.bookings.get({ id: booking.id })).status)
    .not.toBe('cancelled');
  await expect(page.getByText('Цуцлагдсан', { exact: true })).toHaveCount(0);
});

const openWebsite = async (tms: Client, tourId: string) => {
  const title = `Recovery ${unique()}`;

  const channel = await tms.channels.create({
    name: title,
    kind: 'website',
    portal: { kind: 'new', name: title, origins: [] },
  });

  await tms.listings.save({ channelId: channel.id, tourId });

  return channel;
};

test('staff cannot issue a recovery code to a contact without a portal account', async ({
  page,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const channel = await openWebsite(tms, departure.tourId);
  const name = `Бат ${unique()}`;

  const booking = await tms.bookings.create({
    departureId: departure.id,
    channelId: channel.id,
    contactName: name,
    contactEmail: `${unique()}@example.test`,
    passengers: [{ firstName: 'Бат' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await act(page, 'Цахим хандалтыг сэргээх');
  await page
    .getByRole('group', { name: 'Баталгаажуулсан порталын бүртгэл' })
    .getByRole('button')
    .click();
  await page.getByRole('combobox').last().fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await expect(page.getByText('Энэ харилцагч захиалгын порталд бүртгэлгүй байна.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Би аялагч/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Сэргээх код олгох' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^trk_/ })).toHaveCount(0);
  expect(await tms.bookings.guestAccess({ id: booking.id })).toMatchObject({ state: 'none' });
  expect((await tms.bookings.get({ id: booking.id })).ownerCustomerId).toBeNull();
});

test('a booking viewer cannot open guest access or use the recovery actions', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const suffix = unique();
  const channel = await openWebsite(tms, departure.tourId);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    channelId: channel.id,
    passengers: [{ firstName: 'Бат' }],
  });

  const { key: role } = await api.roles.create({
    name: `Booking viewer ${suffix}`,
    permissions: ['tms.booking.view'],
  });

  const credentials = { email: `viewer-${suffix}@example.test`, password: 'E2E-booking-viewer-1' };

  await api.users.invite({ ...credentials, fullName: 'Booking viewer', role });

  const context = await browser.newContext({
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL ?? '', localStorage: [{ name: 'erxes:ui:language', value: '"mn"' }] },
      ],
    },
  });

  try {
    const staff = coreClient(context.request, baseURL);

    await staff.auth.signIn(credentials);
    await staff.auth.onboarded({ language: 'mn' });

    const page = await context.newPage();

    await page.goto(`/tms/bookings/${booking.id}`);
    await expect(page.getByText(booking.number, { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Зочны хандалт', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Зочны хандалтыг цуцлах' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Цахим хандалтыг сэргээх' })).toHaveCount(0);

    const viewer = await pluginClient(context.request, baseURL, pluginURL);

    await expect(viewer.bookings.guestAccess({ id: booking.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.bookings.revokeGuestKey({ id: booking.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  } finally {
    await context.close();
  }
});
