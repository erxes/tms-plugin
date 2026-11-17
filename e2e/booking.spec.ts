import { expect, expectAccessible, expectRefused, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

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

  // The refusal shows in Mongolian, and the booking stays unconfirmed.
  await expect(page.getByText(`${departure.code} хуваарийн суудал дууссан`)).toBeVisible();
  expectRefused(errors, 409);
  expect((await tms.bookings.get({ id: late.id })).status).toBe('pending');
  expect((await tms.departures.get({ id: departure.id })).availableSeats).toBe(0);
});
