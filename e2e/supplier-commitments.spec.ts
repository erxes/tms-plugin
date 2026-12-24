import { randomUUID } from 'node:crypto';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { actOnRow, formPanel } from './records.ts';
import { openDeparture } from './tours.ts';

const words = {
  mn: {
    actions: 'Үйлдэл',
    heading: 'Нийлүүлэгчийн захиалга',
    supplierNone: 'Нийлүүлэгч сонгоогүй',
    search: 'Хайх',
    serviceNone: 'Жагсаалтаас үйлчилгээ сонгоогүй',
    add: 'Нийлүүлэгчийн үйлчилгээний хэрэгцээ нэмэх',
    title: 'Үйлчилгээний хэрэгцээ',
    quantity: 'Шаардлагатай тоо хэмжээ',
    save: 'Хэрэгцээг хадгалах',
    request: 'Үйлчилгээ хүсэх',
    recordRequest: 'Нийлүүлэгчид илгээсэн хүсэлтийг бүртгэх',
    confirm: 'Үйлчилгээг баталгаажуулах',
    confirmQuantity: 'Баталгаажсан тоо хэмжээ',
    confirmRecord: 'Нийлүүлэгчийн баталгааг бүртгэх',
    reference: 'Нийлүүлэгчийн захиалгын дугаар',
    attachment: 'Баталгааны хавсралт',
    file: 'Хавсралтыг татах',
    partial: 'Дутуу тоо хэмжээ: 1',
    partialStatus: 'Хэсэгчлэн баталгаажсан',
    edit: 'Засах',
    changed: 'Дахин баталгаажуулах шаардлагатай',
    history: 'Баталгаажуулалтын түүх',
    cancel: 'Захиалгыг цуцлах',
    reason: 'Шалтгаан',
    cancelRecord: 'Нийлүүлэгчийн цуцлалтыг бүртгэх',
  },
  en: {
    actions: 'Actions',
    heading: 'Supplier commitments',
    supplierNone: 'Supplier undecided',
    search: 'Search',
    serviceNone: 'No catalogue service',
    add: 'Add supplier requirement',
    title: 'Service requirement',
    quantity: 'Required quantity',
    save: 'Save requirement',
    request: 'Request service',
    recordRequest: 'Record supplier request',
    confirm: 'Confirm service',
    confirmQuantity: 'Confirmed quantity',
    confirmRecord: 'Record supplier confirmation',
    reference: 'Supplier reference',
    attachment: 'Confirmation attachment',
    file: 'Download attachment',
    partial: 'Still needed: 1',
    partialStatus: 'Partly confirmed',
    edit: 'Edit',
    changed: 'Reconfirmation required',
    history: 'Confirmation history',
    cancel: 'Cancel commitment',
    reason: 'Reason',
    cancelRecord: 'Record supplier cancellation',
  },
};

for (const language of ['mn', 'en'] as const) {
  test(`staff record a supplier request, evidence, changes and cancellation in ${language}`, async ({
    page,
    tms,
  }, info) => {
    const copy = words[language];
    const title = `Camp confirmation ${unique()}`;
    const departure = await openDeparture(tms, 8);
    const supplier = await tms.suppliers.create({ name: `Camp ${unique()}` });

    const service = await tms.suppliers.addService({
      supplierId: supplier.id,
      name: 'Full board',
      unitCost: 2500,
      currency: 'USD',
      category: 'accommodation',
      unit: 'per_night',
    });

    await tms.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const row = await tms.supplierCommitments.create({
      id: randomUUID(),
      departureId: departure.id,
      supplierId: supplier.id,
      serviceId: service.id,
      title,
      category: 'accommodation',
      unit: 'per_night',
      quantity: 3,
      required: true,
      startDate: departure.startDate,
      endDate: departure.endDate,
    });

    await page.addInitScript(
      (lang) => localStorage.setItem('erxes:ui:language', JSON.stringify(lang)),
      language,
    );

    if (language === 'en') await page.setViewportSize({ width: 390, height: 844 });
    const url = `/tms/departures/${departure.id}?tab=readiness`;

    await page.goto(url);
    await expect(page.getByRole('heading', { name: copy.heading })).toBeVisible();
    await exerciseNewRequirement(page, copy, supplier.name, service.name);
    const card = page.locator('li').filter({ has: page.getByRole('heading', { name: title }) });
    const panel = formPanel(page);

    await actOnRow(page, card, copy.request, copy.actions);
    await panel.getByRole('button', { name: copy.recordRequest }).click();
    await actOnRow(page, card, copy.confirm, copy.actions);
    await panel.getByRole('spinbutton', { name: copy.confirmQuantity }).fill('2');
    await panel.getByRole('textbox', { name: copy.reference }).fill('CAMP-TEST-02');
    await panel.getByLabel(copy.attachment).setInputFiles({
      name: 'supplier-confirmation.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic confirmation evidence'),
    });
    await panel.getByRole('button', { name: copy.confirmRecord, exact: true }).click();

    await expect(card.getByText(copy.partial, { exact: true })).toBeVisible();
    await expect(card.getByText(copy.partialStatus, { exact: true })).toBeVisible();
    await expect(card.getByText('CAMP-TEST-02')).toBeVisible();
    await checkAttachment(page, copy);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      language === 'en' ? 390 : page.viewportSize()?.width,
    );
    await expectAccessible(page);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`supplier-${language}-confirmed.png`) });
    await changeAndCancel(page, copy, title, url);
    expect(
      (await tms.supplierCommitments.history({ id: row.id })).items.map(({ action }) => action),
    ).toEqual(['cancel', 'edit', 'confirm', 'request', 'plan']);
    await page.goto(`/tms/suppliers/${supplier.id}?tab=services`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });
}

type Page = Parameters<typeof expectAccessible>[0];

type Copy = (typeof words)[keyof typeof words];

const checkAttachment = async (page: Page, copy: Copy) => {
  const href = await page.getByRole('link', { name: copy.file }).getAttribute('href');

  expect(href).toMatch(/^\/core\/v1\/files\/.+\/download\?download=1$/);
  const response = await page.request.get(href ?? '');

  expect(response.ok()).toBe(true);
  expect(await response.text()).toBe('Synthetic confirmation evidence');
};

const exerciseNewRequirement = async (
  page: Page,
  copy: Copy,
  supplier: string,
  service: string,
) => {
  const extra = `Extra service ${unique()}`;

  await page.getByRole('button', { name: copy.add, exact: true }).click();
  await page.getByRole('textbox', { name: copy.title }).fill(extra);
  await page.getByText(copy.supplierNone, { exact: true }).click();
  await page.getByPlaceholder(copy.search).fill(supplier);
  await page.getByRole('option', { name: supplier, exact: true }).click();
  await page.getByText(copy.serviceNone, { exact: true }).click();
  await page.getByRole('option', { name: service, exact: true }).click();
  await page.getByRole('spinbutton', { name: copy.quantity }).fill('2');
  await page.getByRole('button', { name: copy.save, exact: true }).click();
  const heading = page.getByRole('heading', { name: extra, exact: true });

  await expect(heading).toBeVisible();
  await expect(
    page
      .locator('li')
      .filter({ has: heading })
      .getByText(`${supplier} · ${service}`, { exact: false }),
  ).toBeVisible();
};

const changeAndCancel = async (page: Page, copy: Copy, title: string, url: string) => {
  const card = page.locator('li').filter({ has: page.getByRole('heading', { name: title }) });
  const panel = formPanel(page);

  await actOnRow(page, card, copy.edit, copy.actions);
  await panel.getByRole('spinbutton', { name: copy.quantity }).fill('4');
  await panel.getByRole('button', { name: copy.save, exact: true }).click();
  await expect(card.getByText(copy.changed, { exact: true })).toBeVisible();
  await page.goto(url);
  await expect(card.getByText(copy.changed, { exact: true })).toBeVisible();
  await card.getByRole('button', { name: copy.history }).click();
  await expect(card.getByText('CAMP-TEST-02')).toBeVisible();
  await expect(card.getByRole('link', { name: copy.file })).toBeVisible();
  await actOnRow(page, card, copy.cancel, copy.actions);
  await panel
    .getByRole('textbox', { name: copy.reason, exact: true })
    .fill('Cancelled with the camp');
  await panel.getByRole('button', { name: copy.cancelRecord, exact: true }).click();
  await expect(card.getByText('Cancelled with the camp')).toBeVisible();
};

test('a staff member with view permission can inspect commitments and is refused changes', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}, info) => {
  const departure = await openDeparture(tms, 4);

  const row = await tms.supplierCommitments.create({
    id: randomUUID(),
    departureId: departure.id,
    title: 'Car hire',
    category: 'transport',
    unit: 'per_day',
    startDate: departure.startDate,
    endDate: departure.endDate,
    quantity: 1,
  });

  const suffix = unique();

  const { key: role } = await api.roles.create({
    name: `Supplier commitment viewer ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `supplier-viewer-${suffix}@example.test`,
    password: 'E2E-supplier-viewer-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Supplier commitment viewer', role });

  const context = await browser.newContext({
    baseURL,
    colorScheme: info.project.name === 'dark' ? 'dark' : 'light',
  });

  try {
    const staff = coreClient(context.request, baseURL);
    await staff.auth.signIn(credentials);
    await staff.auth.onboarded({ language: 'en' });
    const viewer = await pluginClient(context.request, baseURL, pluginURL);
    const page = await context.newPage();

    await page.goto(`/tms/departures/${departure.id}?tab=readiness`);
    await expect(page.getByRole('heading', { name: row.title })).toBeVisible();
    await expect(page.getByRole('button', { name: words.en.add })).toHaveCount(0);
    await expect(page.getByRole('button', { name: words.en.actions, exact: true })).toHaveCount(0);
    await expect(
      viewer.supplierCommitments.update({
        id: row.id,
        expectedVersion: row.version,
        requestId: randomUUID(),
        change: { action: 'request' },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  } finally {
    await context.close();
  }
});
