import { readFile } from 'node:fs/promises';
import { expect, expectAccessible, test } from './fixtures.ts';
import { openDeparture, quietDay } from './tours.ts';

const dayBefore = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() - 1);

  return date.toISOString().slice(0, 10);
};

test('a member opens a scheduled day, sees live seats and books the chosen departure', async ({
  page,
  tms,
}) => {
  const trip = await openDeparture(tms, 3, await quietDay(tms, 760));
  await tms.bookings.create({ departureId: trip.id, passengers: [{ firstName: 'Болд' }] });
  await page.goto(`/tms/calendar?date=${trip.startDate}`);

  const item = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: trip.code, exact: true }) });

  await expect(item).toContainText('3 суудлаас 2 сул');
  const scheduled = page.locator(`[data-day="${trip.startDate}"] button`);
  await expect(scheduled).toHaveAccessibleName(/аялал эхэлнэ/u);
  await expect(scheduled).toContainText('•');
  await expect(page.getByRole('status').filter({ hasText: /сар/u }).first()).toBeVisible();
  const other = dayBefore(trip.startDate);
  await page.locator(`[data-day="${other}"] button`).click();
  await expect(page).toHaveURL(new RegExp(`date=${other}`));
  await expect(item).toHaveCount(0);
  await page.getByRole('button', { name: /^Дараагийн аялал/u }).click();
  await expect(page).toHaveURL(new RegExp(`date=${trip.startDate}`));
  await expect(item).toBeVisible();
  await page.getByRole('button', { name: 'Өнөөдөр', exact: true }).click();
  await expect(item).toHaveCount(0);
  await page.goto(`/tms/calendar?date=${trip.startDate}`);
  await page.reload();
  await expect(item).toBeVisible();
  await expectAccessible(page);
  await item.getByRole('button', { name: `${trip.code} хуваарьт шинэ захиалга` }).click();
  await page.getByRole('textbox', { name: 'Холбоо барих' }).fill('Номин');
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill('Туяа');
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();
  await expect.poll(async () => (await tms.departures.get({ id: trip.id })).availableSeats).toBe(1);
});

test('the guide finds passengers by name, booking and attendance and exports the matching rows', async ({
  page,
  tms,
}) => {
  const trip = await openDeparture(tms, 4, await quietDay(tms));

  const first = await tms.bookings.create({
    departureId: trip.id,
    passengers: [{ firstName: 'Туяа', lastName: 'Дорж' }],
  });

  const second = await tms.bookings.create({
    departureId: trip.id,
    passengers: [{ firstName: 'Саран', lastName: 'Бат' }],
  });

  await tms.bookings.confirm({ id: first.id });
  await tms.bookings.confirm({ id: second.id });

  await page.goto(`/tms/calendar?date=${trip.startDate}`);
  await page.getByRole('button', { name: `${trip.code} хуваарийн аялагчдын жагсаалт` }).click();
  const search = page.getByRole('searchbox', { name: 'Зорчигч хайх' });
  await search.fill('дорж ТУЯА');
  await expect(page.getByText('Нийт 2 зорчигчоос 1 харагдаж байна')).toBeVisible();
  await search.fill(second.number);
  await expect(page.getByRole('row').filter({ hasText: 'Саран' })).toBeVisible();

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV татах' }).click(),
  ]);

  const csv = await readFile(await file.path(), 'utf8');
  expect(csv).toContain(second.number);
  expect(csv).not.toContain(first.number);
  await page.getByRole('combobox', { name: 'Ирц' }).click();
  await page.getByRole('option', { name: 'Ирээгүй' }).click();
  await expect(page.getByText('Тохирох зорчигч олдсонгүй')).toBeVisible();
  await expect(page.getByRole('button', { name: 'CSV татах' })).toBeDisabled();
  await page.getByRole('button', { name: 'Шүүлтүүрийг арилгах' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Туяа' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Саран' })).toBeVisible();
});

test('the read-only calendar shows seats and limits the actions to the member’s role', async ({
  page,
  tms,
}) => {
  const trip = await openDeparture(tms, 2, await quietDay(tms));
  await page.route('**/api/rpc/settings/me**', (route) =>
    route.fulfill({
      json: {
        json: {
          userId: 'calendar-viewer',
          readOnly: true,
          permissions: ['tms.tour.view', 'tms.booking.manage'],
        },
      },
    }),
  );
  await page.goto(`/tms/calendar?date=${trip.startDate}`);

  const item = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: trip.code, exact: true }) });

  await expect(item).toContainText('2 суудлаас 2 сул');
  await expect(item.getByRole('button', { name: /шинэ захиалга/u })).toHaveCount(0);
  await expect(item.getByRole('button', { name: /аялагчдын жагсаалт/u })).toHaveCount(0);
});
