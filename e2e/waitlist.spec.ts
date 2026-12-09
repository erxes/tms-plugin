import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a traveller waits on a full departure without a seat, then books the seat a cancellation frees', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 1);

  const first = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Болд' }],
  });

  await tms.bookings.confirm({ id: first.id });

  await page.goto(`/tms/departures/${departure.id}`);
  await openTab(page, 'Хүлээлгийн жагсаалт');
  await expect(page.getByText('Хүлээж буй хүн алга')).toBeVisible();
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Аялагч' }).fill('Номин Дорж');
  await page.getByRole('textbox', { name: 'Имэйл' }).fill(`nomin.${unique()}@example.mn`);
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).last().click();

  const entry = page.getByRole('row').filter({ hasText: 'Номин' });

  await expect(entry).toContainText('Хүлээж буй');
  await expectAccessible(page);

  // Waiting takes no seat: the departure stays full, with nothing held.
  const full = await tms.departures.get({ id: departure.id });

  expect({
    free: full.availableSeats,
    held: full.heldSeats,
    confirmed: full.confirmedSeats,
  }).toEqual({
    free: 0,
    held: 0,
    confirmed: 1,
  });

  // A cancellation frees the seat and offers it to the first in line, held for them.
  await tms.bookings.cancel({ id: first.id, reason: 'Өвчтэй' });
  await page.reload();
  await expect(entry).toContainText('Санал болгосон');
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(1);

  await entry.getByRole('button', { name: 'Захиалга болгох' }).click();
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  await expect
    .poll(async () => {
      const after = await tms.departures.get({ id: departure.id });

      return { free: after.availableSeats, held: after.heldSeats };
    })
    .toEqual({ free: 0, held: 1 });
  await expect(page.getByText('Номин Дорж').first()).toBeVisible();
  expect(errors).toEqual([]);
});
