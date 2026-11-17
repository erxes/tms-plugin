import type { Client } from '@tms/api';
import { expect, expectAccessible, test, unique } from './fixtures.ts';

const inDays = (days: number) => {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

/** A published two-day tour, priced for adults, with one open departure of `seats`. */
const openDeparture = async (tms: Client, seats: number) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Говийн аялал ${code}`,
    durationDays: 2,
    description: 'Элсэн манхан, хавцал, гэрт хоноглох.',
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({
    id: draft.id,
    days: [1, 2].map((dayNumber) => ({ dayNumber, title: `${dayNumber}-р өдөр` })),
  });
  await tms.itineraries.publish({ id: draft.id });
  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 1_000_000 });
  await tms.tours.setStatus({ id: tour.id, status: 'published' });

  const departure = await tms.departures.create({
    tourId: tour.id,
    startDate: inDays(30),
    capacity: seats,
  });

  await tms.departures.open({ id: departure.id });

  return departure;
};

const travellers = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ firstName: `Аялагч ${at + 1}`, lastName: 'Бат' }));

test('a member confirms a booking from its page and the departure counts its seats', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    contactName: 'Сараа Бат',
    contactEmail: `saraa.${unique()}@example.mn`,
    passengers: travellers(3),
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await expect(page.getByText(booking.number).first()).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Бусад үйлдэл' }).first().click();
  await page.getByRole('menuitem', { name: 'Батлах' }).click();
  await expect(page.getByText('Баталгаажсан').first()).toBeVisible();

  await expect
    .poll(async () => (await tms.departures.get({ id: departure.id })).confirmedSeats)
    .toBe(3);
  expect(errors).toEqual([]);
});

test('a booking past the seats left is refused, and the departure keeps its seats', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 2);

  const first = await tms.bookings.create({
    departureId: departure.id,
    passengers: travellers(2),
  });

  await tms.bookings.confirm({ id: first.id });

  const late = await tms.bookings.create({
    departureId: departure.id,
    passengers: travellers(1),
    hold: false,
  });

  await page.goto(`/tms/bookings/${late.id}`);
  await page.getByRole('button', { name: 'Бусад үйлдэл' }).first().click();
  await page.getByRole('menuitem', { name: 'Батлах' }).click();

  // The refusal shows, and the booking stays unconfirmed.
  await expect(
    page.locator('[data-sonner-toast][data-type="error"], [role="status"]').first(),
  ).toBeVisible();
  expect((await tms.bookings.get({ id: late.id })).status).toBe('pending');
  expect((await tms.departures.get({ id: departure.id })).availableSeats).toBe(0);
  expect(errors).toEqual([]);
});
