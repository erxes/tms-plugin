import { expect, expectAccessible, test, unique } from './fixtures.ts';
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
  await page.getByRole('textbox', { name: 'Нэр' }).first().fill('Цэцэг');
  await page.getByRole('button', { name: 'Аялагч нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).last().fill('Ариун');
  // The second traveller is a name on the booking only, not a customer.
  await page.getByRole('checkbox', { name: 'Зөвхөн нэр бүртгэх' }).last().check();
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
  expect(detail.passengers[1]?.customerId).toBeNull();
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

test('staff issue a recovery code only after confirming the booking and account', async ({
  page,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const title = `Recovery ${unique()}`;

  const channel = await tms.channels.create({
    name: title,
    kind: 'website',
    portal: { kind: 'new', name: title, origins: [] },
  });

  await tms.listings.save({ channelId: channel.id, tourId: departure.tourId });

  const booking = await tms.bookings.create({
    departureId: departure.id,
    channelId: channel.id,
    contactName: 'Бат',
    contactEmail: `${unique()}@example.test`,
    passengers: [{ firstName: 'Бат' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await act(page, 'Цахим хандалтыг сэргээх');
  await page
    .getByRole('textbox', { name: 'Баталгаажуулсан бүртгэлийн харилцагчийн ID' })
    .fill(booking.customerId ?? '');
  await page
    .getByRole('textbox', { name: 'Баталгаажуулсан хүсэлтийн дугаар' })
    .fill('E2E-VERIFIED');
  await page.getByRole('button', { name: 'Сэргээх код олгох' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^trk_/ })).toHaveCount(0);
  await page
    .getByRole('checkbox', {
      name: 'Би аялагч, захиалга болон порталын бүртгэлийг баталгаажуулсан.',
    })
    .check();
  await page.getByRole('button', { name: 'Сэргээх код олгох' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^trk_[\w-]{43}$/ })).toBeVisible();
  expect((await tms.bookings.get({ id: booking.id })).ownerCustomerId).toBeNull();
});
