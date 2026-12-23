import { readFile } from 'node:fs/promises';
import type { Client } from '@tms/api';
import type { Browser } from '@playwright/test';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { inDays, openDeparture } from './tours.ts';

const makeFit = async (tms: Client) => {
  const suffix = unique();
  const name = `Synthetic FIT contact ${suffix}`;
  const email = `fit-contact-${suffix}@example.test`;
  const startDate = inDays(5);

  const enquiry = await tms.enquiries.create({
    contactName: name,
    contactEmail: email,
    market: 'inbound',
    adults: 1,
    destinations: ['Gobi'],
    travelFrom: startDate,
    travelUntil: inDays(6),
  });

  const quote = await tms.quotations.create({
    enquiryId: enquiry.id,
    label: `Quote for ${name}`,
    currency: 'MNT',
  });

  await tms.quotations.update({
    id: quote.id,
    validUntil: inDays(4),
    markupPercent: '20',
    days: [
      { dayNumber: 1, title: 'Gobi' },
      { dayNumber: 2, title: 'Return' },
    ],
  });
  await tms.quotations.saveLines({
    id: quote.id,
    lines: [
      {
        kind: 'additional',
        description: 'Transport',
        quantity: '1',
        unitCost: 100_000,
        currency: 'MNT',
        exchangeRate: '1',
      },
    ],
  });
  await tms.quotations.issue({ id: quote.id });
  await tms.quotations.accept({ id: quote.id });

  const plan = await tms.quotations.previewDeparturePlan({ quotationId: quote.id, startDate });

  const booking = await tms.quotations.convert({
    quotationId: quote.id,
    startDate,
    reviewToken: plan.reviewToken ?? '',
    customerSlot: 0,
    travellers: [{}],
  });

  const tour = await tms.tours.get({ id: booking.tourId });
  const departure = await tms.departures.get({ id: booking.departureId });

  expect(tour.name).toMatch(/^FIT-[0-9A-F]{12}$/);
  // A persisted private row with the same sensitive fields as a pre-fix conversion.
  await tms.tours.update({ id: tour.id, name: `Archived quote for ${name}`, description: email });

  return { tour, departure, booking, name, email, enquiry };
};

const memberContext = async (
  browser: Browser,
  baseURL: string | undefined,
  credentials: { email: string; password: string },
  language: 'en' | 'mn',
) => {
  const context = await browser.newContext({
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL ?? '',
          localStorage: [{ name: 'erxes:ui:language', value: JSON.stringify(language) }],
        },
      ],
    },
  });

  const core = coreClient(context.request, baseURL);

  await core.auth.signIn(credentials);
  await core.auth.onboarded({ language });

  return { context, core };
};

test('tour-only staff see stable neutral FIT labels in both languages and cannot open private records', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}, evidence) => {
  const { tour, departure, booking, name, email, enquiry } = await makeFit(tms);
  const publicDeparture = await openDeparture(tms, 4);

  await expect(
    api.activities.list({ targetType: 'tms.tour', targetId: tour.id }),
  ).resolves.toHaveProperty('data');
  await expect(
    api.activities.list({ targetType: 'tms.departure', targetId: departure.id }),
  ).resolves.toHaveProperty('data');
  const suffix = unique();

  const role = await api.roles.create({
    name: `FIT tour-only ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `fit-viewer-${suffix}@example.test`,
    password: 'Test-only-ops-privacy-1',
  };

  await api.users.invite({ ...credentials, fullName: 'FIT viewer', role: role.key });

  for (const language of ['en', 'mn'] as const) {
    const { context, core } = await memberContext(browser, baseURL, credentials, language);

    try {
      const viewer = await pluginClient(context.request, baseURL, pluginURL);
      const page = await context.newPage();

      await page.goto(`/tms/operations?tourId=${tour.id}`);
      const row = page.getByRole('article', { name: departure.code, exact: true });
      await expect(row.getByRole('heading', { name: new RegExp(tour.name) })).toBeVisible();
      await expect(page.getByText(name, { exact: false })).toHaveCount(0);
      await expect(page.getByText(email, { exact: false })).toHaveCount(0);
      await expect(row.getByRole('link', { name: /Manifest|Аялагчдын жагсаалт/ })).toHaveCount(0);
      await expectAccessible(page);
      await row.screenshot({ path: evidence.outputPath(`fit-tour-viewer-${language}.png`) });
      await page.goto('/tms/reports');
      await expect(
        page.getByText(language === 'en' ? /You can’t open Reports/ : /Та Тайлан-г нээх эрхгүй/),
      ).toBeVisible();
      await expect(
        viewer.reports.profitability({ from: departure.startDate, to: departure.startDate }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await page.screenshot({ path: evidence.outputPath(`reports-denied-${language}.png`) });
      await expect(viewer.bookings.get({ id: booking.id })).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(viewer.enquiries.get({ id: enquiry.id })).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(
        core.activities.list({ targetType: 'tms.tour', targetId: tour.id }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        core.activities.list({ targetType: 'tms.departure', targetId: departure.id }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        core.activities.list({ targetType: 'tms.departure', targetId: publicDeparture.id }),
      ).resolves.toHaveProperty('data');
    } finally {
      await context.close();
    }
  }
});

test('finance-only staff export neutral FIT titles in their authorised profitability CSV', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}) => {
  const { tour, departure, name, email } = await makeFit(tms);
  const suffix = unique();

  const role = await api.roles.create({
    name: `FIT finance reader ${suffix}`,
    permissions: ['tms.tour.view', 'tms.cost.view'],
  });

  const credentials = {
    email: `fit-finance-${suffix}@example.test`,
    password: 'Test-only-ops-privacy-1',
  };

  await api.users.invite({ ...credentials, fullName: 'FIT finance reader', role: role.key });
  const { context } = await memberContext(browser, baseURL, credentials, 'en');

  try {
    const viewer = await pluginClient(context.request, baseURL, pluginURL);
    const page = await context.newPage();

    await page.goto('/tms/reports');
    await expect(page.getByRole('table').getByText(tour.name, { exact: true })).toBeVisible();
    await expect(page.getByRole('figure')).not.toContainText(name);
    await expect(page.getByRole('figure')).not.toContainText(email);
    await expect(page.getByText('Outstanding supplier payables')).toHaveCount(0);
    await page.getByRole('button', { name: 'All columns', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Actual margin' })).toBeVisible();
    await expect(page.getByText('Outstanding supplier payables')).toHaveCount(0);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export CSV', exact: true }).first().click(),
    ]);

    const csv = await readFile(await download.path(), 'utf8');

    expect(csv).toContain(tour.name);
    expect(csv).toContain(departure.code);
    expect(csv).not.toContain(name);
    expect(csv).not.toContain(email);
    await expect(viewer.bookings.list({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
  } finally {
    await context.close();
  }
});
