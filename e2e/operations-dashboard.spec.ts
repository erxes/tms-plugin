import type { Locator, Page } from '@playwright/test';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { inDays, openDeparture } from './tours.ts';

const words = {
  en: {
    heading: 'Departure operations',
    filter: 'Filter',
    tourFilter: 'Tour',
    all: 'All',
    ready: 'Ready',
    blockedRisk: 'Blocked',
    blocked: 'Blocking issues',
    stale: 'This departure was signed off earlier.',
    readiness: 'Readiness, suppliers and tasks',
    task: 'Overdue tasks: 1',
    checklist: 'Checklist: 0 of 1 required tasks done',
    search: 'Search',
  },
  mn: {
    heading: 'Гаралтын үйл ажиллагаа',
    filter: 'Шүүлтүүр',
    tourFilter: 'Аялал',
    all: 'Бүгд',
    ready: 'Бэлэн',
    blockedRisk: 'Саадтай',
    blocked: 'Гаралтыг хориглох асуудлууд',
    stale: 'Энэ хуваарийг өмнө нь',
    readiness: 'Бэлэн байдал, нийлүүлэгч, ажлууд',
    task: 'Хугацаа хэтэрсэн ажил: 1',
    checklist: 'Жагсаалт: шаардлагатай 1 даалгавраас 0 хийгдсэн',
    search: 'Хайх',
  },
};

const widths = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };

const checkLayout = async (
  page: Page,
  row: Locator,
  viewport: (typeof widths)[keyof typeof widths],
) => {
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  await expectAccessible(page);
};

for (const language of ['mn', 'en'] as const) {
  test(`staff filter the dashboard and open the departure with a new blocker in ${language}`, async ({
    page,
    tms,
  }, result) => {
    const copy = words[language];
    const departure = await openDeparture(tms, 5, inDays(5));

    const tour = await tms.tours.get({ id: departure.tourId });

    const guide = await tms.resources.create({
      type: 'guide',
      name: `Dashboard guide ${unique()}`,
    });

    await tms.assignments.assign({ departureId: departure.id, resourceId: guide.id });
    await tms.operations.markReady({ id: departure.id });
    await tms.tasks.create({
      departureId: departure.id,
      title: `Confirm arrivals ${unique()}`,
      required: true,
      dueAt: new Date(Date.now() - 60_000),
    });

    await page.addInitScript(
      (lang) => localStorage.setItem('erxes:ui:language', JSON.stringify(lang)),
      language,
    );
    await page.setViewportSize(widths.desktop);

    await page.goto('/tms/operations');
    await expect(page.getByRole('heading', { level: 1, name: copy.heading })).toBeVisible();
    const row = page.getByRole('article', { name: departure.code, exact: true });

    const level = (name: string) =>
      page.getByRole('button', { name: new RegExp(`^${name} `, 'u') });

    await page.getByRole('button', { name: copy.filter, exact: true }).click();
    await page.getByRole('option', { name: copy.tourFilter, exact: true }).click();
    await page.getByPlaceholder(copy.search).fill(tour.code);
    await page.getByRole('option', { name: `${tour.code} · ${tour.name}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]tourId=${tour.id}(?:&|$)`));
    await expect(row).toBeVisible();
    await level(copy.ready).click();
    await expect(row).toHaveCount(0);
    await expect(level(copy.blockedRisk)).toHaveAccessibleName(`${copy.blockedRisk} 1`);
    await page.getByRole('button', { name: `${copy.all} 1`, exact: true }).click();
    await expect(page).not.toHaveURL(/[?&]risk=/u);
    await expect(row).toBeVisible();
    await expect(
      row.getByRole('link', {
        name: language === 'mn' ? 'Баг ба тээврийн хэрэгсэл' : 'Team and vehicles',
      }),
    ).toHaveAttribute('href', `/tms/departures/${departure.id}?tab=team`);
    await level(copy.blockedRisk).click();
    await expect(page).toHaveURL(/[?&]risk=blocked(?:&|$)/u);
    await expect(row.getByRole('heading', { name: copy.blocked })).toBeVisible();
    await expect(row.getByText(copy.stale, { exact: false })).toBeVisible();
    await expect(row.getByText(copy.task)).toBeVisible();
    await expect(row.getByRole('link', { name: guide.name })).toHaveAttribute(
      'href',
      `/tms/resources/${guide.id}?tab=assignments`,
    );
    await expect(row.getByRole('checkbox')).toHaveCount(0);
    await expect(
      page.getByRole('checkbox', {
        name: language === 'mn' ? 'Бүх мөрийг сонгох' : 'Select all rows',
        exact: true,
      }),
    ).toHaveCount(0);
    await checkLayout(page, row, widths.desktop);
    await page.screenshot({
      path: result.outputPath(`departure-operations-desktop-${language}.png`),
    });
    await page.setViewportSize(widths.mobile);
    await page.reload();
    await checkLayout(page, row, widths.mobile);
    await row.screenshot({
      path: result.outputPath(`departure-operations-mobile-${language}.png`),
    });
    await row.getByRole('link', { name: copy.readiness }).click();
    await expect(page).toHaveURL(new RegExp(`/tms/departures/${departure.id}\\?tab=readiness$`));
    await expect(page.getByRole('heading', { name: copy.checklist, exact: true })).toBeVisible();
  });
}

test('a tour viewer can read operations without gaining manifest or editing access', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}) => {
  const departure = await openDeparture(tms, 5, inDays(5));
  const suffix = unique();

  const { key: role } = await api.roles.create({
    name: `Operations reader ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `operations-${suffix}@example.test`,
    password: 'E2E-operations-reader-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Operations reader', role });

  const context = await browser.newContext({
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL ?? '', localStorage: [{ name: 'erxes:ui:language', value: '"en"' }] },
      ],
    },
  });

  try {
    const staff = coreClient(context.request, baseURL);

    await staff.auth.signIn(credentials);
    await staff.auth.onboarded({ language: 'en' });
    const viewer = await pluginClient(context.request, baseURL, pluginURL);
    const page = await context.newPage();

    await page.goto(`/tms/operations?tourId=${departure.tourId}`);
    const row = page.getByRole('article', { name: departure.code, exact: true });
    await expect(row).toBeVisible();
    await expect(row.getByRole('link', { name: 'Manifest' })).toHaveCount(0);
    await expect(row.getByRole('link', { name: 'Readiness, suppliers and tasks' })).toBeVisible();
    await expect(viewer.operations.markReady({ id: departure.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.operations.manifest({ departureId: departure.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  } finally {
    await context.close();
  }
});
