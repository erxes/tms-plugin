import type { Locator, Page } from '@playwright/test';
import type { Client } from '@tms/api';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { openDeparture } from './tours.ts';

const copy = {
  mn: {
    assign: 'Томилох',
    until: 'Хүртэл',
    from: 'Эхлэх',
    type: 'Төрөл',
    vehicle: 'Тээврийн хэрэгсэл',
    guide: 'Хөтөч',
    driver: 'Жолооч',
    minimumSeats: 'Суудлын доод тоо',
    language: 'Хөтөчийн хэл',
    passengers: 'Баталгаажсан зорчигч: 2',
    search: 'Нөөц хайх',
    conflict: 'Томилгоо давхцаж байна',
    free: 'Томилгоо давхцаагүй',
    pick: (name: string) => `${name} сонгох`,
    weekly: 'Долоо хоногийн хуваарь',
    next: 'Дараагийн долоо хоног',
    previous: 'Өмнөх долоо хоног',
    more: 'Цааш ачаалах',
  },
  en: {
    assign: 'Assign',
    until: 'Until',
    from: 'From',
    type: 'Type',
    vehicle: 'Vehicle',
    guide: 'Guide',
    minimumSeats: 'Minimum seats',
    language: 'Guide language',
    passengers: 'Confirmed passengers: 2',
    search: 'Search resources',
    conflict: 'Assignment conflict',
    free: 'No assignment conflict',
    pick: (name: string) => `Select ${name}`,
    weekly: 'Weekly schedule',
    next: 'Next week',
    previous: 'Previous week',
    more: 'Load more',
  },
};

const dispatchFixture = async (tms: Client) => {
  const suffix = unique();
  const departure = await openDeparture(tms, 12);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Саран' }, { firstName: 'Бат' }],
  });

  const other = await tms.departures.create({
    tourId: departure.tourId,
    startDate: departure.startDate,
    capacity: 12,
  });

  const van = await tms.resources.create({
    type: 'vehicle',
    name: `A0 van ${suffix}`,
    capacity: 8,
  });

  const car = await tms.resources.create({
    type: 'vehicle',
    name: `A0 car ${suffix}`,
    capacity: 1,
  });

  const guide = await tms.resources.create({
    type: 'guide',
    name: `A0 guide ${suffix}`,
    languages: ['English'],
  });

  const otherGuide = await tms.resources.create({
    type: 'guide',
    name: `A0 other guide ${suffix}`,
    languages: ['Mongolian'],
  });

  await tms.bookings.confirm({ id: booking.id });
  await tms.assignments.assign({ departureId: other.id, resourceId: guide.id });

  return { departure, other, van, car, guide, otherGuide, suffix };
};

const findInSchedule = async (page: Page, assignment: Locator, moreLabel: string) => {
  const table = page.getByRole('table');
  const more = page.getByRole('button', { name: moreLabel, exact: true });

  await expect(table).toBeVisible();

  while (!(await assignment.isVisible()) && (await more.isVisible())) {
    const rows = table.getByRole('row');
    const count = await rows.count();

    await more.click();
    await expect.poll(() => rows.count()).toBeGreaterThan(count);
  }

  await expect(assignment).toBeVisible();
};

for (const language of ['mn', 'en'] as const) {
  test(`a dispatcher filters candidates, assigns a timed vehicle and finds it in the week (${language})`, async ({
    page,
    tms,
  }) => {
    const words = copy[language];
    const { departure, other, van, car, guide, otherGuide, suffix } = await dispatchFixture(tms);

    await page.addInitScript(
      (locale) => localStorage.setItem('erxes:ui:language', JSON.stringify(locale)),
      language,
    );
    await page.goto(`/tms/departures/${departure.id}?tab=team`);
    await expect(page.getByText(words.passengers, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: words.assign, exact: true }).click();
    await page.getByRole('textbox', { name: words.search }).fill(suffix);
    const type = page.getByRole('combobox', { name: words.type });

    await type.click();
    await page.getByRole('option', { name: words.guide, exact: true }).click();
    await page.getByRole('textbox', { name: words.language }).fill('English');
    const busy = page.getByRole('listitem').filter({ hasText: guide.name });

    await expect(busy).toContainText(words.conflict);
    await expect(page.getByText(otherGuide.name, { exact: true })).toHaveCount(0);
    await busy.getByRole('button', { name: other.code, exact: true }).click();
    await expect(page.getByText(other.code, { exact: true }).first()).toBeVisible();

    await page.goto(`/tms/departures/${departure.id}?tab=team`);
    await page.getByRole('button', { name: words.assign, exact: true }).click();
    await page.getByRole('textbox', { name: words.search }).fill(suffix);
    await type.click();
    await page.getByRole('option', { name: words.vehicle, exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: words.minimumSeats })).toHaveValue('2');
    await page.getByLabel(words.from, { exact: true }).fill(`${departure.startDate}T10:00`);
    await page.getByLabel(words.until, { exact: true }).fill(`${departure.startDate}T12:00`);
    await expect(page.getByText(car.name, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText: van.name })).toContainText(
      words.free,
    );
    await page.getByRole('button', { name: words.pick(van.name) }).click();
    await page.getByRole('button', { name: words.assign, exact: true }).click();
    await expect(page.getByRole('button', { name: van.name, exact: true })).toBeVisible();
    await expect(tms.assignments.list({ departureId: departure.id })).resolves.toMatchObject([
      {
        resourceId: van.id,
        startsLocal: `${departure.startDate}T10:00`,
        endsLocal: `${departure.startDate}T12:00`,
      },
    ]);

    await page.goto('/tms/resources');
    await page.getByRole('link', { name: words.weekly }).click();
    await expect(page).toHaveURL(/\/resources\/schedule$/u);
    await page.goto(`/tms/resources/schedule?date=${departure.startDate}`);
    await type.click();
    await page.getByRole('option', { name: words.vehicle, exact: true }).click();

    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: new RegExp(van.name, 'u') }) });

    const scheduled = row.getByRole('button', { name: departure.code, exact: true });

    await findInSchedule(page, scheduled, words.more);
    await expect(row).toContainText('10:00 – 12:00');
    await page.getByRole('button', { name: words.next, exact: true }).click();
    await expect(scheduled).toHaveCount(0);
    await page.getByRole('button', { name: words.previous, exact: true }).click();
    await findInSchedule(page, scheduled, words.more);
    await expectAccessible(page);
    await scheduled.click();
    await expect(page.getByText(departure.code, { exact: true }).first()).toBeVisible();
  });
}

test('a real tour viewer can inspect the schedule and cannot assign or release', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const suffix = unique();

  const van = await tms.resources.create({
    type: 'vehicle',
    name: `A0 reader ${suffix}`,
    capacity: 4,
  });

  const assignment = await tms.assignments.assign({
    departureId: departure.id,
    resourceId: van.id,
  });

  const { key: role } = await api.roles.create({
    name: `Schedule viewer ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `schedule-${suffix}@example.test`,
    password: 'E2E-schedule-viewer-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Schedule viewer', role });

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

    await page.goto(`/tms/departures/${departure.id}?tab=team`);
    await expect(page.getByRole('button', { name: van.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Томилох', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Чөлөөлөх', exact: true })).toHaveCount(0);
    await page.goto(`/tms/resources/schedule?date=${departure.startDate}`);
    await findInSchedule(
      page,
      page.getByRole('button', { name: departure.code, exact: true }).first(),
      copy.mn.more,
    );

    const viewer = await pluginClient(context.request, baseURL, pluginURL);

    await expect(
      viewer.assignments.assign({ departureId: departure.id, resourceId: van.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.assignments.release({ id: assignment.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  } finally {
    await context.close();
  }
});

test('jump to a week, keep the resource type and scroll days without losing names', async ({
  page,
  tms,
}) => {
  await tms.resources.create({ type: 'driver', name: 'A Driver ' + unique() });
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto('/tms/resources/schedule?date=2030-01-07&type=driver');
  const grid = page.getByRole('region', { name: copy.mn.weekly });
  const name = grid.getByRole('rowheader').first();
  await expect(name).toBeVisible();
  await page.getByRole('button', { name: /Огноо сонгох/u }).click();
  await page.locator('[data-day="2030-01-21"] button').click();
  await expect(page).toHaveURL(/date=2030-01-21/u);
  await page.reload();
  await expect(page).toHaveURL(/type=driver/u);
  await expect(grid.getByRole('columnheader')).toHaveCount(8);
  await expect(grid.getByRole('columnheader').nth(1)).toContainText('21');
  await expect(name).toContainText(copy.mn.driver);
  const left = () => name.evaluate((element) => element.getBoundingClientRect().left);
  const pinned = await left();
  await grid.hover();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 320);
  await page.keyboard.up('Shift');
  await expect.poll(() => grid.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await left()).toBe(pinned);
  await page.getByRole('button', { name: 'Энэ долоо хоног' }).click();
  await expect(page).not.toHaveURL(/date=/u);
  await expect(grid.locator('th[aria-current="date"]')).toHaveCount(1);
});
