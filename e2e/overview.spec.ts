import { coreClient, expect, expectAccessible, expectRefused, test, unique } from './fixtures.ts';
import { inDays, openDeparture } from './tours.ts';

test('the overview lists what needs attention and opens the overdue bookings behind it', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 5, inDays(10));

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: `Хоцорсон ${unique()}`, passengerType: 'adult' }],
  });

  await tms.bookings.setSchedule({
    id: booking.id,
    rows: [
      { kind: 'deposit', dueDate: inDays(-2), amount: 300_000 },
      { kind: 'balance', dueDate: departure.startDate, amount: 700_000 },
    ],
  });

  await page.goto('/tms/overview');

  const attention = page.getByRole('region', { name: 'Анхаарах зүйлс' });

  await expect(attention).toBeVisible();
  // Only what has something to act on is listed; the clear checks are counted.
  await expect(attention.getByText(/төрлийн ажил хүлээгдэж байна/)).toBeVisible();
  await expectAccessible(page);
  await attention.screenshot({ path: result.outputPath('attention.png') });

  await attention.getByRole('link', { name: /Төлбөр хэтэрсэн захиалга/ }).click();

  await expect(page).toHaveURL(/\/tms\/bookings\?advanced=/);
  await expect(page.getByText(booking.number, { exact: true }).first()).toBeVisible();

  // The filter lives in the address, so a reload keeps it.
  await page.reload();
  await expect(page.getByText(booking.number, { exact: true }).first()).toBeVisible();

  // The overdue amount fits its narrow column, its overdue part a hint.
  const owed = page.getByTitle(/3,000\.00 хугацаа хэтэрсэн/).first();

  await expect(owed).toBeVisible();
  expect(
    await owed.evaluate((element) => {
      const cell = element.parentElement?.getBoundingClientRect();
      const box = element.getBoundingClientRect();

      return Boolean(cell && box.left >= cell.left && box.right <= cell.right);
    }),
  ).toBe(true);
  await page.screenshot({ path: result.outputPath('overdue-bookings.png') });
});

test('a tour viewer sees no booking or enquiry figures among what needs attention', async ({
  api,
  baseURL,
  browser,
}, result) => {
  const suffix = unique();

  const { key: role } = await api.roles.create({
    name: `Overview reader ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `overview-${suffix}@example.test`,
    password: 'E2E-overview-reader-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Overview reader', role });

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

    await page.goto('/tms/overview');

    const attention = page.getByRole('region', { name: 'Анхаарах зүйлс' });

    await expect(attention.getByText(/төрлийн ажил хүлээгдэж байна/)).toBeVisible();
    await expect(attention.getByRole('link', { name: /Төлбөр хэтэрсэн захиалга/ })).toHaveCount(0);
    await expect(attention.getByRole('link', { name: /Цуцлах хүсэлт/ })).toHaveCount(0);
    await expect(attention.getByRole('link', { name: /Хариу хүлээж буй үнийн санал/ })).toHaveCount(
      0,
    );
    await attention.screenshot({ path: result.outputPath('attention-viewer.png') });
  } finally {
    await context.close();
  }
});

test('a failed attention request can be retried without leaving the overview', async ({
  page,
  errors,
}) => {
  const endpoint = '**/api/rpc/reports/attention**';
  await page.route(endpoint, (route) =>
    route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } }),
  );
  await page.goto('/tms/overview');
  const attention = page.getByRole('region', { name: 'Анхаарах зүйлс' });
  const retry = attention.getByRole('button', { name: 'Дахин оролдох' });

  await expect(retry).toBeVisible();
  expectRefused(errors, 503);
  await page.unroute(endpoint);
  await retry.click();
  await expect(attention.getByText(/төрлийн ажил хүлээ/)).toBeVisible();
  await expect(attention.getByRole('alert')).toHaveCount(0);
  await expect(retry).toHaveCount(0);
});

test('the departures card reaches the bottom of the overview', async ({ page, tms }) => {
  const { startDate, code } = await openDeparture(tms, 5, inDays(10));

  await page.setViewportSize({ width: 1660, height: 1400 });

  // A period with one departure, then one with none.
  for (const period of [`${startDate}..${startDate}`, '2031-01-01..2031-01-08']) {
    await page.goto(`/tms/overview?period=${period}`);

    const card = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Энэ хугацааны хуваарь' }) });

    await expect(
      period.startsWith(startDate)
        ? card.getByText(code, { exact: true })
        : card.getByText('Энэ хугацаанд хуваарь алга'),
    ).toBeVisible();

    // The page's own padding is all that is left below the card.
    await expect
      .poll(async () => {
        const box = await card.boundingBox();

        return box && Math.round(1400 - box.y - box.height);
      })
      .toBeLessThanOrEqual(12);
  }
});
