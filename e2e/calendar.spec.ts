import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openDeparture, quietDay } from './tours.ts';

const display = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Харагдац', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Жагсаалт', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name, exact: true }).click();
  await page.keyboard.press('Escape');
};

const openCalendar = async (page: Page, date: string) => {
  await page.goto(`/tms/departures?date=${date}`);
  await display(page, 'Хуанли');
  await expect(page.getByRole('table', { name: 'Сарын хуваарь' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Аяллын хуанли' })).toHaveCount(0);
};

const topOf = (node: Element) => node.getBoundingClientRect().top;

const card = (page: Page, code: string) =>
  page.getByRole('cell').getByRole('button', { name: new RegExp(`${code}$`) });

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
  await openCalendar(page, trip.startDate);
  const tripCard = card(page, trip.code);
  await expect(tripCard).toContainText('Цаг товлоогүй');
  await tripCard.click();
  const item = page.getByRole('dialog', { name: trip.code });
  await expect(item).toContainText('3 суудлаас 2 сул');
  await page.keyboard.press('Escape');
  const hint = page.getByText('Shift дарж гүйлгэн өдрүүдээр шилжинэ');
  await expect(hint).toBeHidden();
  await page.getByRole('button', { name: 'Огноо сонгох' }).click();
  await expect(hint).toBeVisible();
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
  await expect(tripCard).toBeVisible();
  await page.getByRole('button', { name: 'Өмнөх сар', exact: true }).click();
  await expect(tripCard).toHaveCount(0);
  await page.getByRole('button', { name: 'Дараагийн сар', exact: true }).click();
  await expect(tripCard).toBeVisible();
  await page.getByRole('button', { name: 'Өнөөдөр', exact: true }).click();
  await expect(tripCard).toHaveCount(0);
  await page.goto(`/tms/departures?date=${trip.startDate}`);
  await page.reload();
  await expect(tripCard).toBeVisible();
  await expectAccessible(page);
  await tripCard.click();
  await item.getByRole('button', { name: `${trip.code} хуваарьт шинэ захиалга` }).click();
  await expect(item).toHaveCount(0);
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

  await openCalendar(page, trip.startDate);
  await card(page, trip.code).click();
  await page.getByRole('button', { name: `${trip.code} хуваарийн аялагчдын жагсаалт` }).click();
  await expect(page.getByRole('dialog', { name: trip.code, exact: true })).toHaveCount(0);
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
  await openCalendar(page, trip.startDate);
  await card(page, trip.code).click();

  const item = page.getByRole('dialog', { name: trip.code });
  await expect(item).toContainText('2 суудлаас 2 сул');
  await expect(item.getByRole('button', { name: /шинэ захиалга/u })).toHaveCount(0);
  await expect(item.getByRole('button', { name: /аялагчдын жагсаалт/u })).toHaveCount(0);
});

test('the grid groups starts by hour and follows the channel', async ({ page, tms }, result) => {
  const trip = await openDeparture(tms, 6, await quietDay(tms, 1100));
  const channel = await tms.channels.create({ name: `Говь ${unique()}`, kind: 'agent' });
  const other = await tms.channels.create({ name: `Орхон ${unique()}`, kind: 'agent' });
  const startDate = trip.startDate;
  await tms.listings.save({ channelId: channel.id, tourId: trip.tourId });
  await tms.departures.update({ id: trip.id, departureTime: '07:30' });

  const late = await tms.departures.create({
    tourId: trip.tourId,
    capacity: 4,
    startDate,
    departureTime: '22:45',
  });

  const alongside = await tms.departures.create({
    tourId: trip.tourId,
    capacity: 5,
    startDate,
    departureTime: '07:30',
  });

  await page.goto(`/tms/departures?channel=${channel.id}&date=${startDate}`);
  await expect(page.getByText(trip.code, { exact: true })).toBeVisible();
  await display(page, 'Хуанли');
  await expect(page.getByText('3 бүртгэл', { exact: true })).toBeVisible();
  const morning = page.getByRole('row').filter({ hasText: '07:00' });
  await expect(morning.getByRole('button')).toHaveCount(2);
  await expect(card(page, alongside.code)).toContainText('07:30');
  await expect(page.getByRole('row').filter({ hasText: '22:00' })).toContainText('22:45');
  await expect(card(page, late.code)).toBeVisible();

  const all = page.getByRole('columnheader').getByRole('checkbox');
  const hour = morning.getByRole('rowheader').getByRole('checkbox');
  const picks = morning.getByRole('cell').getByRole('checkbox');
  const evening = page.getByRole('cell').getByRole('checkbox', { name: `${late.code} сонгох` });

  await expect(page.getByRole('rowheader').getByRole('checkbox')).toHaveCount(2);
  await expect(picks).toHaveCount(2);
  await picks.first().click();
  await expect(hour).toHaveAttribute('aria-checked', 'mixed');
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await hour.click();
  await expect(picks.last()).toBeChecked();
  await expect(evening).not.toBeChecked();
  await all.click();
  await expect(evening).toBeChecked();
  await expect(all).toBeChecked();
  await all.click();
  await expect(picks.first()).not.toBeChecked();
  await expect(hour).not.toBeChecked();
  await expect(evening).not.toBeChecked();
  await page.screenshot({ path: result.outputPath('calendar.png') });
  const area = page.getByRole('region', { name: 'Сарын хуваарь' });
  const header = area.getByRole('columnheader').nth(1);
  const top = await header.evaluate(topOf);
  await area.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => area.evaluate((grid) => grid.scrollTop)).toBeGreaterThan(0);
  expect(await header.evaluate(topOf)).toBe(top);
  await page.getByRole('button', { name: /Суваг солих/ }).click();
  await page.getByRole('menuitemradio', { name: other.name }).click();
  await expect(page.getByText('Энэ сард эхлэх аялал алга.')).toBeVisible();
  await expect(page.getByText('0 бүртгэл', { exact: true })).toBeVisible();
  await expect(page.getByRole('table').getByRole('checkbox')).toHaveCount(0);
  await expect(card(page, trip.code)).toHaveCount(0);
  await display(page, 'Хүснэгт');
  await expect(page.getByRole('table', { name: 'Сарын хуваарь' })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`channel=${other.id}`));
  await page.reload();
  await expect(page.getByRole('button', { name: /Суваг солих/ })).toContainText(other.name);
  await expect(page.getByRole('table', { name: 'Сарын хуваарь' })).toHaveCount(0);
});

test('a whole month scrolls sideways with Shift, trackpad and drag while the times stay pinned', async ({
  page,
}) => {
  await openCalendar(page, '2040-02-01');
  const region = page.getByRole('region', { name: 'Сарын хуваарь' });
  const dates = region.getByRole('columnheader').getByRole('button');
  await expect(dates).toHaveCount(29);
  await expect(dates.last()).toContainText('29');
  const left = () => region.evaluate((grid) => grid.scrollLeft);
  const time = region.getByRole('rowheader').first();
  const x = await time.evaluate((cell) => cell.getBoundingClientRect().left);
  await region.hover();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 400);
  await page.keyboard.up('Shift');
  await expect.poll(left).toBeGreaterThan(300);
  expect(await region.evaluate((grid) => grid.scrollTop)).toBe(0);
  const afterShift = await left();
  await page.mouse.wheel(400, 0);
  await expect.poll(left).toBeGreaterThan(afterShift);
  const afterSwipe = await left();
  const bounds = await region.boundingBox();

  if (!bounds) throw new Error('The calendar has no bounds');
  await page.mouse.move(bounds.x + 500, bounds.y + 120);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 300, bounds.y + 120, { steps: 6 });
  await page.mouse.up();
  await expect.poll(left).toBeGreaterThan(afterSwipe);
  expect(await time.evaluate((cell) => cell.getBoundingClientRect().left)).toBe(x);
  await expect(page).toHaveURL(/date=2040-02-01/);
  await page.getByRole('button', { name: 'Дараагийн сар', exact: true }).click();
  await expect(dates).toHaveCount(31);
  await page.getByRole('button', { name: 'Дараагийн сар', exact: true }).click();
  await expect(dates).toHaveCount(30);
  await page.goto('/tms/departures?date=2041-02-28');
  await expect(dates).toHaveCount(28);
  await expect(dates.last()).toBeInViewport();
});

test('past calendar cards use the scheduled return and keep the recorded status in details', async ({
  page,
  tms,
}, result) => {
  const { today } = await tms.departures.calendar({});
  const yesterday = dayBefore(today);
  const startDate = dayBefore(yesterday);
  const trip = await openDeparture(tms, 4, startDate);

  const add = async (endDate: string, returnTime?: string) => {
    const row = await tms.departures.create({
      tourId: trip.tourId,
      startDate,
      endDate,
      returnTime,
      capacity: 5,
      bookingCutoff: null,
    });

    await tms.departures.open({ id: row.id });

    return row.code;
  };

  const midnight = await add(today, '00:00');
  const running = await add(today);

  await page.goto(`/tms/departures?date=${startDate}&searchValue=${trip.code}`);
  await display(page, 'Хуанли');
  const past = card(page, trip.code);
  await expect(past).toContainText('Өнгөрсөн');
  await expect(past).not.toContainText('Нээлттэй');
  await expect(card(page, midnight)).toContainText('Өнгөрсөн');
  await expect(card(page, running)).toContainText('Нээлттэй');
  await expect(card(page, running)).not.toContainText('Өнгөрсөн');
  await past.click();
  const details = page.getByRole('dialog', { name: trip.code });
  await expect(details).toContainText('Бүртгэл дэх төлөв: Нээлттэй');
  await expect(details.getByRole('button', { name: /шинэ захиалга/u })).toHaveCount(0);
  await expect(details.getByRole('button', { name: /аялагчдын жагсаалт/u })).toBeVisible();
  await page.keyboard.press('Escape');
  await card(page, midnight).click();
  await expect(
    page.getByRole('dialog', { name: midnight }).getByRole('button', { name: /шинэ захиалга/u }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(past).toContainText('Өнгөрсөн');
  await page.screenshot({ path: result.outputPath('past-calendar.png') });
  await expectAccessible(page);
});

test('the date picker fits beside filters on desktop and mobile', async ({ page }) => {
  await openCalendar(page, '2032-02-01');
  const picker = page.getByRole('button', { name: 'Огноо сонгох' });
  const filter = page.getByRole('button', { name: 'Шүүлтүүр', exact: true });
  const top = await picker.evaluate(topOf);
  expect(Math.abs(top - (await filter.evaluate(topOf)))).toBeLessThan(4);
  await page.setViewportSize({ width: 320, height: 740 });

  for (const control of [picker, filter]) await expect(control).toBeInViewport({ ratio: 1 });
  await picker.click();
  const today = page.getByRole('button', { name: 'Өнөөдөр', exact: true });
  await expect(today).toBeInViewport({ ratio: 1 });
  await page.locator('[data-day="2032-02-20"] button').click();
  await expect(page).toHaveURL(/date=2032-02-20/);
  const headers = page.getByRole('columnheader');
  await expect(headers.getByRole('button', { pressed: true })).toBeInViewport();
});
