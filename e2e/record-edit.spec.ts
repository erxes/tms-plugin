import type { Page } from '@playwright/test';
import { coreClient, pluginClient, expect, expectAccessible, test, unique } from './fixtures.ts';
import { act, actOnRow } from './records.ts';
import { picture, openDeparture, inDays } from './tours.ts';

const edit = (page: Page) => act(page, 'Засах');

const start = async (page: Page, path: string) => {
  await page.goto('/tms/' + path);
  await edit(page);
};

const save = async (page: Page) => {
  const button = page.getByRole('button', { name: 'Хадгалах', exact: true });

  await button.click();
  await expect(button).toHaveCount(0);
};

test('a channel edit keeps portal settings and closed notes after reloading', async ({
  page,
  tms,
}, info) => {
  const channel = await tms.channels.create({
    name: 'Agency ' + unique(),
    kind: 'agent',
    commissionPercent: 8,
    notes: 'Түнш',
  });

  await start(page, 'channels/' + channel.id);
  const commission = page.locator('input[name=commissionPercent]');
  await expect(commission).toHaveValue('8');
  await commission.fill('12.5');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('channel-edit.png') });
  await save(page);
  await page.reload();
  await edit(page);
  await expect(commission).toHaveValue('12.5');
  expect(await tms.channels.get({ id: channel.id })).toMatchObject({
    kind: 'agent',
    notes: 'Түнш',
    portalId: channel.portalId,
  });
});

test('supplier terms and rating save together without changing company', async ({ page, tms }) => {
  const supplier = await tms.suppliers.create({
    name: 'Бааз ' + unique(),
    serviceArea: 'Говь',
    notes: 'Зун',
  });

  await start(page, 'suppliers/' + supplier.id);
  await page.locator('input[name=rating]').fill('4');
  await page.locator('input[name=paymentTerms]').fill('30 хоног');
  await save(page);
  expect(await tms.suppliers.get({ id: supplier.id })).toMatchObject({
    companyId: supplier.companyId,
    rating: 4,
    paymentTerms: '30 хоног',
    serviceArea: 'Говь',
    notes: 'Зун',
  });
});

test('resource editing preserves tags and the day rate in minor units', async ({
  page,
  tms,
}, info) => {
  const fields = {
    type: 'guide' as const,
    name: 'Хөтөч ' + unique(),
    languages: ['Англи'],
    skills: ['Алхалт'],
    currency: 'MNT',
    costRate: 234567,
    notes: 'Тайлбар',
  };

  const resource = await tms.resources.create(fields);
  await page.goto('/tms/resources/' + resource.id);
  await expect(page.getByText(fields.notes)).toBeVisible();
  await page.screenshot({ path: info.outputPath('resource-detail.png') });
  await edit(page);
  await expect(page.locator('input[name=costRate]')).toHaveValue('2345.67');
  const name = page.locator('input[name=name]');
  await name.fill('Цуцлах');
  await page.getByRole('button', { name: 'Цуцлах', exact: true }).click();
  await edit(page);
  await expect(name).toHaveValue(fields.name);
  await name.fill('Хөтөч Бат');
  await page.screenshot({ path: info.outputPath('resource-edit.png') });
  await save(page);
  expect(await tms.resources.get({ id: resource.id })).toMatchObject({
    ...fields,
    name: 'Хөтөч Бат',
  });
});

test('enquiry edits keep the selected tour, dates, requirements and budget', async ({
  page,
  tms,
}) => {
  const tour = await tms.tours.create({
    name: 'Говь ' + unique(),
    durationDays: 2,
    currency: 'MNT',
  });

  const trip = {
    tourId: tour.id,
    adults: 2,
    children: 1,
    travelFrom: inDays(10),
    travelUntil: inDays(15),
    flexibleDates: true,
    destinations: ['Говь'],
    guideNeeded: true,
    guideLanguages: ['en'],
    budget: 123456,
    budgetCurrency: 'MNT',
    specialRequests: 'Тайлбар',
  };

  const enquiry = await tms.enquiries.create({
    ...trip,
    contactName: 'Бат ' + unique(),
    market: 'domestic',
  });

  await start(page, 'enquiries/' + enquiry.id);
  await expect(page.getByRole('button', { name: new RegExp(tour.name) })).toBeVisible();
  await page.locator('input[name=adults]').fill('3');
  await save(page);
  expect(await tms.enquiries.get({ id: enquiry.id })).toMatchObject({ ...trip, adults: 3 });
});

test('tour and departure edits preserve the schedule, description and itinerary length', async ({
  page,
  tms,
}) => {
  const dep = await openDeparture(tms, 4);
  const tour = await tms.tours.get({ id: dep.tourId });
  await start(page, 'tours/' + dep.tourId);
  await page.locator('input[name=name]').fill('Говь');
  const pictures = page.getByRole('group', { name: 'Аяллын зургууд' });
  await page.getByRole('button', { name: /Тайлбар ба зургууд/ }).click();
  await pictures.locator('input[type=file]').setInputFiles(picture('tour.png'));
  await expect(pictures.locator('img')).toHaveCount(1);
  await save(page);
  expect(await tms.tours.get({ id: dep.tourId })).toMatchObject({
    name: 'Говь',
    durationDays: 2,
    description: tour.description,
    market: tour.market,
  });
  expect(await tms.tours.images({ id: dep.tourId })).toHaveLength(1);
  await page.reload();
  await edit(page);
  await page.getByRole('button', { name: /Тайлбар ба зургууд/ }).click();
  await expect(pictures.locator('img')).toHaveCount(1);
  await start(page, 'departures/' + dep.id);
  await page.locator('input[name=minParticipants]').fill('2');
  await save(page);
  expect(await tms.departures.get({ id: dep.id })).toMatchObject({
    minParticipants: 2,
    capacity: 4,
    startDate: dep.startDate,
  });
});

test('editing a booking reference keeps the agreed amounts, notes and passengers', async ({
  page,
  tms,
}) => {
  const dep = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: dep.id,
    passengers: [{ firstName: 'Бат' }],
    notes: 'Тайлбар',
    discount: 500,
  });

  await start(page, 'bookings/' + booking.id);
  await page.locator('input[name=externalReference]').fill('Ref-01');
  await save(page);
  expect(await tms.bookings.get({ id: booking.id })).toMatchObject({
    externalReference: 'Ref-01',
    totalAmount: booking.totalAmount,
    price: { discount: 500 },
    notes: 'Тайлбар',
    passengers: [{ firstName: 'Бат' }],
  });
});

test('a manager can change public details without seeing or overwriting rates or contracts', async ({
  browser,
  baseURL,
  pluginURL,
  api,
  tms,
}, info) => {
  const suffix = unique();

  const resource = await tms.resources.create({
    name: 'Guide ' + suffix,
    type: 'guide',
    costRate: 80000,
    currency: 'MNT',
  });

  const supplier = await tms.suppliers.create({
    name: 'Hotel ' + suffix,
    contractReference: 'PRIVATE-' + suffix,
  });

  const { key: role } = await api.roles.create({
    name: 'Operations ' + suffix,
    permissions: ['tms.tour.view', 'tms.resource.manage', 'tms.supplier.manage'],
  });

  const credentials = { email: 'ops-' + suffix + '@example.test', password: 'E2E-ops-manager-1' };
  await api.users.invite({ ...credentials, fullName: 'Operations team', role });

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
    const plugin = await pluginClient(context.request, baseURL, pluginURL);
    const limited = await context.newPage();
    await start(limited, 'resources/' + resource.id);
    await limited.locator('input[name=name]').fill('Ганаа');
    await expect(limited.locator('[name=costRate]')).toHaveCount(0);
    await save(limited);
    expect(await tms.resources.get({ id: resource.id })).toMatchObject({
      name: 'Ганаа',
      costRate: 80000,
      currency: 'MNT',
    });
    await expect(
      plugin.resources.update({ id: resource.id, costRate: null }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await start(limited, 'suppliers/' + supplier.id);
    await limited.locator('input[name=serviceArea]').fill('Орхон');
    await expect(limited.locator('[name=contractReference]')).toHaveCount(0);
    await limited.screenshot({ path: info.outputPath('supplier-limited.png') });
    await save(limited);
    expect(await tms.suppliers.get({ id: supplier.id })).toMatchObject({
      serviceArea: 'Орхон',
      contractReference: 'PRIVATE-' + suffix,
    });
    await expect(
      plugin.suppliers.update({ id: supplier.id, contractReference: '' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  } finally {
    await context.close();
  }
});

test('a row’s menu opens its record on the edit form, and only while it can change', async ({
  page,
  tms,
}, info) => {
  const name = 'Хөтөч ' + unique();
  const resource = await tms.resources.create({ type: 'guide', name });

  await page.goto('/tms/resources');

  const row = page.getByRole('row').filter({ hasText: name });
  const field = page.locator('input[name=name]');

  await actOnRow(page, row, 'Засах');
  await expect(field).toHaveValue(name);
  await page.screenshot({ path: info.outputPath('row-edit.png') });
  await field.fill(name + ' Б');
  await save(page);
  expect(await tms.resources.get({ id: resource.id })).toMatchObject({ name: name + ' Б' });

  // Closing the panel mid-edit forgets the form: the name opens the details.
  await actOnRow(page, row, 'Засах');
  await expect(field).toBeVisible();
  await page
    .getByRole('complementary')
    .last()
    .getByRole('button', { name: 'Хаах', exact: true })
    .click();
  await expect(field).toHaveCount(0);
  await row.getByText(name).click();
  await expect(page.getByRole('tabpanel').last()).toContainText(name);
  await expect(field).toHaveCount(0);

  const dep = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: dep.id,
    passengers: [{ firstName: 'Бат' }],
  });

  await tms.bookings.cancel({ id: booking.id, reason: 'Өвчтэй' });
  await page.goto('/tms/bookings');
  await page
    .getByRole('row')
    .filter({ hasText: booking.number })
    .getByRole('button', { name: 'Үйлдэл', exact: true })
    .click();
  await expect(page.getByRole('option', { name: 'Нээх', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Засах' })).toHaveCount(0);
});
