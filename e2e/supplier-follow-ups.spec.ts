import { randomUUID } from 'node:crypto';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { actOnRow, formPanel } from './records.ts';
import { inDays, openDeparture } from './tours.ts';

const words = {
  en: {
    actions: 'Actions',
    pick: 'Pick a member',
    record: 'Record follow-up',
    save: 'Save follow-up',
    date: 'Next follow-up date',
    note: 'Record a follow-up note',
    overdue: 'Follow-up overdue',
    resolve: 'Resolve follow-up',
    resolved: 'Follow-up resolved',
    link: 'Readiness, suppliers and tasks',
    showAll: 'Show all supplier commitments',
  },
  mn: {
    actions: 'Үйлдэл',
    pick: 'Гишүүн сонгох',
    record: 'Эргэн холболтыг бүртгэх',
    save: 'Эргэн холболтыг хадгалах',
    date: 'Дараагийн эргэн холбогдох огноо',
    note: 'Эргэн холболтын тэмдэглэл оруулах',
    overdue: 'Эргэн холбогдох хугацаа хэтэрсэн',
    resolve: 'Эргэн холболтыг шийдвэрлэх',
    resolved: 'Эргэн холболт шийдвэрлэгдсэн',
    link: 'Бэлэн байдал, нийлүүлэгч, ажлууд',
    showAll: 'Нийлүүлэгчийн бүх захиалгыг харах',
  },
};

for (const language of ['en', 'mn'] as const) {
  test(`supplier follow-up is recorded and resolved in ${language}`, async ({
    page,
    tms,
    api,
  }, info) => {
    const copy = words[language];
    const suffix = unique();
    const departure = await openDeparture(tms, 8, inDays(7));
    const supplier = await tms.suppliers.create({ name: `Camp ${suffix}` });
    await tms.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const target = await tms.supplierCommitments.create({
      id: randomUUID(),
      departureId: departure.id,
      supplierId: supplier.id,
      title: `Rooms ${suffix}`,
      quantity: 6,
      required: true,
      category: 'accommodation',
      unit: 'per_night',
      startDate: departure.startDate,
      endDate: departure.endDate,
      confirmBy: inDays(-1),
    });

    await tms.supplierCommitments.update({
      id: target.id,
      requestId: randomUUID(),
      expectedVersion: target.version,
      change: { action: 'request' },
    });
    await page.addInitScript(
      (lang) => localStorage.setItem('erxes:ui:language', JSON.stringify(lang)),
      language,
    );

    if (language === 'en') await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`/tms/operations?tourId=${departure.tourId}`);
    const article = page.getByRole('article', { name: departure.code, exact: true });
    await expect(article).toContainText(/Overdue follow-ups: 1|Хугацаа хэтэрсэн: 1/);
    await article.getByRole('link', { name: copy.link }).click();

    const commitment = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: target.title, exact: true }) });

    const followUp = commitment.getByRole('listitem');
    const panel = formPanel(page);

    await expect(commitment.getByText(copy.overdue, { exact: true })).toBeVisible();
    await actOnRow(page, followUp, copy.record, copy.actions);
    const note = `Synthetic follow-up call ${suffix}`;
    await panel.getByLabel(copy.date).fill(inDays(3));
    await panel.getByLabel(copy.note).fill(note);
    const { user } = await api.auth.me();
    await panel.getByText(copy.pick, { exact: true }).click();
    await page
      .getByRole('option')
      .filter({ has: page.getByText(user.fullName ?? '', { exact: true }) })
      .click();
    await expectAccessible(page);
    await panel.getByRole('button', { name: copy.save, exact: true }).click();
    await expect(commitment.getByText(note, { exact: true })).toBeVisible();
    await page.reload();
    await expect(commitment.getByText(note, { exact: true })).toBeVisible();
    expect((await tms.operations.dashboard({})).assignedSupplierFollowUps).toEqual(
      expect.arrayContaining([expect.objectContaining({ commitmentId: target.id })]),
    );

    const taskLink = page.getByRole('link', {
      name: /Supplier confirmation follow-up|Нийлүүлэгчийн баталгаажуулалтыг лавлах/,
    });

    await expect(taskLink).toHaveAttribute('href', new RegExp(`commitment=${target.id}`));
    await taskLink.click();
    await expect(page.getByRole('link', { name: copy.showAll, exact: true })).toBeVisible();
    await commitment.screenshot({ path: info.outputPath(`supplier-follow-up-${language}.png`) });
    await actOnRow(page, followUp, copy.resolve, copy.actions);
    await panel.getByRole('button', { name: copy.resolve, exact: true }).click();
    await expect(commitment.getByText(copy.resolved, { exact: true })).toBeVisible();
    const dashboard = await tms.operations.dashboard({ tourId: departure.tourId });
    expect(dashboard.items).toMatchObject([
      { risk: 'blocked', supplierFollowUps: { resolved: 1 } },
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()?.width,
    );
  });
}

test('tour-view-only staff receive safe reminder state without notes or controls', async ({
  api,
  tms,
  browser,
  baseURL,
  pluginURL,
}) => {
  const suffix = unique();
  const departure = await openDeparture(tms, 8, inDays(7));
  const note = `Private synthetic supplier note ${suffix}`;

  const commitment = await tms.supplierCommitments.create({
    id: randomUUID(),
    departureId: departure.id,
    notes: note,
    unit: 'per_unit',
    category: 'other',
    title: `Commitment ${suffix}`,
    required: true,
    startDate: departure.startDate,
    endDate: departure.endDate,
    confirmBy: inDays(-1),
  });

  const list = await tms.supplierCommitments.list({ departureId: departure.id });
  const followUp = list.items[0]?.followUps[0];

  const update = {
    id: commitment.id,
    kind: 'confirmation' as const,
    action: 'schedule' as const,
    expectedVersion: followUp?.version ?? 0,
    expectedCondition: followUp?.condition ?? '',
    expectedCommitmentVersion: commitment.version,
    day: inDays(5),
    assigneeUserId: null,
    note,
  };

  await tms.supplierCommitments.updateFollowUp(update);

  const role = await api.roles.create({
    name: `Supplier viewer ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: `follow-up-viewer-${suffix}@example.test`,
    password: `Follow-up-${crypto.randomUUID()}`,
  };

  await api.users.invite({ ...credentials, fullName: 'Supplier viewer', role: role.key });

  const context = await browser.newContext({ baseURL });

  try {
    const core = coreClient(context.request, baseURL);
    await core.auth.signIn(credentials);
    await core.auth.onboarded({ language: 'en' });
    const viewer = await pluginClient(context.request, baseURL, pluginURL);
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('erxes:ui:language', JSON.stringify('en')));
    await page.goto(`/tms/departures/${departure.id}?tab=readiness&commitment=${commitment.id}`);
    await expect(page.getByRole('heading', { name: commitment.title, exact: true })).toBeVisible();
    await expect(page.getByText('Scheduled follow-up', { exact: true })).toBeVisible();
    await expect(page.getByText(note)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Actions', exact: true })).toHaveCount(0);
    expect(
      JSON.stringify(await viewer.supplierCommitments.list({ departureId: departure.id })),
    ).not.toContain(note);
    await expect(viewer.supplierCommitments.updateFollowUp(update)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  } finally {
    await context.close();
  }
});
