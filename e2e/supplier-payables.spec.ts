import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from '@tms/api';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { actOnRow, formPanel } from './records.ts';
import { inDays, openDeparture } from './tours.ts';

const copy = {
  en: {
    actions: 'Actions',
    draft: 'Draft supplier payable',
    create: 'Create payable draft',
    due: 'Payable due date',
    invoice: 'Supplier invoice reference',
    file: 'Supporting document',
    attachment: 'Download attachment',
    rate: 'Rate (MNT per 1 USD)',
    link: 'Open supplier payables',
    approve: 'Approve payable',
    record: 'Record supplier payment',
    partial: 'Partially paid',
    amount: 'Supplier payment amount (USD)',
    date: 'Payment date',
    reference: 'Transfer or receipt reference',
    history: 'Supplier payment history',
    profit: 'Departure profitability',
    export: 'Export CSV',
  },
  mn: {
    actions: 'Үйлдэл',
    draft: 'Нийлүүлэгчийн өглөгийн ноорог үүсгэх',
    create: 'Өглөгийн ноорог үүсгэх',
    due: 'Өглөг төлөх эцсийн огноо',
    invoice: 'Нийлүүлэгчийн нэхэмжлэхийн дугаар',
    file: 'Нотлох баримт',
    attachment: 'Хавсралтыг татах',
    rate: 'Ханш (1 USD тутамд MNT)',
    link: 'Нийлүүлэгчийн өглөгийг харах',
    approve: 'Өглөгийг батлах',
    record: 'Нийлүүлэгчийн төлбөр бүртгэх',
    partial: 'Хэсэгчлэн төлсөн',
    amount: 'Нийлүүлэгчид төлсөн дүн (USD)',
    date: 'Төлбөрийн огноо',
    reference: 'Шилжүүлэг эсвэл баримтын дугаар',
    history: 'Нийлүүлэгчийн төлбөрийн түүх',
    profit: 'Аяллын товлолын ашигт ажиллагаа',
    export: 'CSV татах',
  },
};

const supplierCase = async (tms: Client) => {
  const code = unique();
  const departure = await openDeparture(tms, 8, inDays(8));
  const supplier = await tms.suppliers.create({ name: `Supplier ${code}` });
  await tms.suppliers.setStatus({ id: supplier.id, status: 'approved' });

  const draft = await tms.supplierCommitments.create({
    id: randomUUID(),
    departureId: departure.id,
    supplierId: supplier.id,
    title: `Rooms ${code}`,
    category: 'accommodation',
    unit: 'per_night',
    quantity: 2,
    startDate: departure.startDate,
    endDate: departure.endDate,
  });

  const requested = await tms.supplierCommitments.update({
    id: draft.id,
    expectedVersion: draft.version,
    requestId: randomUUID(),
    change: { action: 'request' },
  });

  const confirmed = await tms.supplierCommitments.update({
    id: draft.id,
    expectedVersion: requested.version,
    requestId: randomUUID(),
    change: {
      action: 'confirm',
      confirmedQuantity: 2,
      agreedAmount: 10_000,
      agreedCurrency: 'USD',
    },
  });

  return { departure, supplier, confirmed, reference: `Synthetic invoice ${code}` };
};

for (const lang of ['en', 'mn'] as const) {
  test(`staff draft, approve and record a foreign supplier payment in ${lang}`, async ({
    page,
    tms,
  }, info) => {
    const words = copy[lang];
    const { departure, confirmed, reference } = await supplierCase(tms);

    if (lang === 'en') await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      (language) => localStorage.setItem('erxes:ui:language', JSON.stringify(language)),
      lang,
    );
    await page.goto(`/tms/departures/${departure.id}?tab=readiness&commitment=${confirmed.id}`);

    const source = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: confirmed.title, exact: true }) });

    const panel = formPanel(page);

    await actOnRow(page, source, words.draft, words.actions);
    await panel.getByLabel(words.due).fill(inDays(5));
    await panel.getByRole('textbox', { name: words.invoice }).fill(reference);
    await panel.getByRole('spinbutton', { name: words.rate, exact: true }).fill('3.5');
    await panel.getByLabel(words.file).setInputFiles({
      name: 'synthetic-supplier-evidence.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic invoice evidence'),
    });
    await panel.getByRole('button', { name: words.create, exact: true }).click();
    await source.getByRole('link', { name: words.link, exact: true }).click();

    const card = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: new RegExp(reference) }) });

    const attachment = await card
      .getByRole('link', { name: words.attachment, exact: true })
      .getAttribute('href');

    expect(attachment).toMatch(/^\/core\/v1\/files\/.+\/download\?download=1$/);
    expect(await (await page.request.get(attachment ?? '')).text()).toBe(
      'Synthetic invoice evidence',
    );
    await actOnRow(page, card, words.approve, words.actions);
    await panel.getByRole('button', { name: words.approve, exact: true }).click();
    await actOnRow(page, card, words.record, words.actions);
    await panel.getByRole('spinbutton', { name: words.amount }).fill('25.00');
    await panel.getByLabel(words.date).fill(inDays(0));
    await panel.getByRole('textbox', { name: words.reference }).fill('Synthetic settled transfer');
    await panel.getByRole('spinbutton', { name: words.rate, exact: true }).fill('3.2');
    await expectAccessible(page);
    await panel.getByRole('button', { name: words.record, exact: true }).click();
    await expect(card.getByText(words.partial, { exact: true })).toBeVisible();
    await card.getByRole('button', { name: words.history }).click();
    await expect(card.getByText(/Synthetic settled transfer/)).toBeVisible();

    expect(await tms.reports.departureProfitability({ departureId: departure.id })).toMatchObject({
      invoiced: 0,
      cashReceived: 0,
      outstandingPayables: 26_250,
      plannedCost: 0,
      actualCost: null,
    });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: words.export, exact: true }).click(),
    ]);

    expect(await readFile(await download.path(), 'utf8')).toContain('262.50');
    await expect(page.getByRole('heading', { name: words.profit, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()?.width,
    );
    await card.screenshot({ path: info.outputPath(`supplier-payables-${lang}.png`) });
  });
}

test('a tour-view-only member sees neither supplier finance nor its export entry point', async ({
  tms,
  api,
  browser,
  baseURL,
  pluginURL,
}) => {
  const { departure, confirmed, reference } = await supplierCase(tms);
  await tms.supplierPayables.create({
    id: randomUUID(),
    commitmentId: confirmed.id,
    expectedCommitmentVersion: confirmed.version,
    dueDate: inDays(3),
    invoiceReference: reference,
    exchangeRate: 3.5,
  });

  const role = await api.roles.create({
    name: `Supplier view only ${unique()}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `payable-viewer-${unique()}@example.test`,
    password: 'Synthetic-payables-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Supplier finance viewer', role: role.key });
  const context = await browser.newContext({ baseURL });

  try {
    const core = coreClient(context.request, baseURL);
    await core.auth.signIn(credentials);
    await core.auth.onboarded({ language: 'en' });
    const viewer = await pluginClient(context.request, baseURL, pluginURL);
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('erxes:ui:language', JSON.stringify('en')));
    await page.goto(`/tms/departures/${departure.id}?tab=costs`);
    await expect(page.getByText('You need the cost permission.')).toBeVisible();
    await expect(page.getByText(reference)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);

    const scope = { departureId: departure.id };
    await expect(viewer.supplierPayables.list(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.reports.departureProfitability(scope)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  } finally {
    await context.close();
  }
});
