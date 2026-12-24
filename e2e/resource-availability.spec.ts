import type { Page } from '@playwright/test';
import { coreClient, expect, expectAccessible, pluginClient, test, unique } from './fixtures.ts';
import { actOnRow } from './records.ts';
import { openResourceWeek } from './resourceWeek.ts';
import { openDeparture } from './tours.ts';

const copy = {
  mn: {
    actions: 'Үйлдэл',
    add: 'Завгүй хугацаа нэмэх',
    from: 'Эхлэх',
    until: 'Хүртэл',
    other: 'Бусад завгүй хугацаа',
    reason: 'Ажилтны чөлөө',
    active: 'Ашиглах боломжгүй',
    pending: 'Шийдвэрлэх шаардлагатай',
    save: 'Хадгалах',
    inspect: 'Давхцлыг шалгах',
    conflicts: 'Давхацсан томилолт',
    title: 'Долоо хоногийн хуваарь',
    next: 'Дараагийн долоо хоног',
    blocker: 'Гаралтаас өмнө давхацсан нөөцийн завгүй хугацааг зохицуулна уу',
    resolve: 'Хугацааг шийдвэрлэсэн гэж тэмдэглэх',
    confirm: 'Шийдвэрлэснийг баталгаажуулах',
    resolved: 'Шийдвэрлэсэн',
    history: (name: string) => `${name}-ийн завгүй хугацааг бүртгэлээ`,
  },
  en: {
    actions: 'Actions',
    add: 'Add unavailability',
    from: 'From',
    until: 'Until',
    other: 'Other unavailability',
    reason: 'Vehicle maintenance',
    active: 'Unavailable',
    pending: 'Pending resolution',
    save: 'Save',
    inspect: 'Inspect conflicts',
    conflicts: 'Conflicting assignments',
    title: 'Weekly schedule',
    next: 'Next week',
    blocker: 'Resolve conflicting resource unavailability before departure',
    resolve: 'Resolve period',
    confirm: 'Confirm resolution',
    resolved: 'Resolved',
    history: (name: string) => `Recorded unavailability for ${name}`,
  },
};

type Words = (typeof copy)[keyof typeof copy];

const recordPending = async (page: Page, words: Words, date: string) => {
  await page.getByRole('button', { name: words.add }).click();
  await page.getByLabel(words.from, { exact: false }).fill(`${date}T08:00`);
  await page.getByLabel(words.until, { exact: false }).fill(`${date}T10:00`);
  await page.getByText(words.other, { exact: true }).click();
  await page.getByRole('option', { name: words.reason, exact: true }).click();
  await page.getByText(words.active, { exact: true }).click();
  await page.getByRole('option', { name: words.pending, exact: true }).click();
  await page.getByRole('button', { name: words.save, exact: true }).click();
  await expect(page.getByRole('heading', { name: words.reason, exact: true })).toBeVisible();
};

for (const language of ['mn', 'en'] as const) {
  test(`staff review a pending assignment conflict and resolve the period in ${language}`, async ({
    page,
    tms,
  }, result) => {
    const words = copy[language];
    const departure = await openDeparture(tms, 5);

    const resource = await tms.resources.create({
      type: language === 'mn' ? 'guide' : 'vehicle',
      name: `Dispatch ${unique()}`,
    });

    const assignment = await tms.assignments.assign({
      departureId: departure.id,
      resourceId: resource.id,
    });

    await tms.operations.markReady({ id: departure.id });

    await page.addInitScript(
      (lang) => localStorage.setItem('erxes:ui:language', JSON.stringify(lang)),
      language,
    );

    if (language === 'en') await page.setViewportSize({ width: 390, height: 844 });

    const resourceUrl = `/tms/resources/${resource.id}?tab=availability`;
    await page.goto(resourceUrl);
    await recordPending(page, words, departure.startDate);
    await page.getByRole('button', { name: words.inspect }).click();
    await expect(
      page.getByRole('list', { name: words.conflicts }).getByText(departure.code),
    ).toBeVisible();

    await page.goto(`/tms/departures/${departure.id}?tab=readiness`);
    await expect(page.getByText(`${words.blocker} (${resource.name}).`)).toBeVisible();

    await openResourceWeek(page, { date: departure.startDate, search: resource.name, language });
    const calendar = page.getByRole('region', { name: words.title, exact: true });

    await expect(calendar.getByText(words.reason, { exact: true })).toBeVisible();
    await expect(calendar.getByText(words.pending, { exact: true })).toBeVisible();
    await expect(
      calendar.getByRole('button', { name: departure.code, exact: true }).first(),
    ).toBeVisible();

    const overflowingDays = await calendar
      .getByRole('cell')
      .evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth).length);

    expect(overflowingDays).toBe(0);
    await expectAccessible(page);

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()?.width,
    );
    await page.screenshot({ path: result.outputPath(`resource-availability-${language}.png`) });
    await page.getByRole('button', { name: words.next }).click();
    await expect(calendar.getByText(words.reason, { exact: true })).toHaveCount(0);

    await page.goto(resourceUrl);
    await actOnRow(
      page,
      page.getByRole('listitem').filter({ hasText: words.reason }),
      words.resolve,
      words.actions,
    );
    await page.getByRole('button', { name: words.confirm }).click();
    await expect(page.getByText(words.resolved, { exact: true })).toBeVisible();
    expect(await tms.assignments.list({ departureId: departure.id })).toMatchObject([
      { id: assignment.id },
    ]);
    expect((await tms.operations.readiness({ id: departure.id })).ready).toBe(true);

    await page.goto(`/tms/resources/${resource.id}?tab=activity`);
    await expect(page.getByText(words.history(resource.name))).toBeVisible();
  });
}

test('a resource viewer sees the period and cannot manage it', async ({
  api,
  baseURL,
  browser,
  pluginURL,
  tms,
}) => {
  const resource = await tms.resources.create({ type: 'driver', name: `Driver ${unique()}` });

  const period = await tms.resourceUnavailability.create({
    resourceId: resource.id,
    kind: 'leave',
    startsLocal: '2030-06-01T08:00',
    endsLocal: '2030-06-01T12:00',
    description: 'Management note',
  });

  const suffix = unique();

  const { key: role } = await api.roles.create({
    name: `Availability reader ${suffix}`,
    permissions: ['tms.tour.view'],
  });

  const credentials = { email: `reader-${suffix}@example.test`, password: 'E2E-resource-reader-1' };

  await api.users.invite({ ...credentials, fullName: 'Availability reader', role });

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

    await page.goto(`/tms/resources/${resource.id}?tab=availability`);
    await expect(page.getByRole('heading', { name: 'Staff leave' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add unavailability' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Actions', exact: true })).toHaveCount(0);
    await expect(page.getByText('Management note')).toHaveCount(0);
    await expect(
      viewer.resourceUnavailability.update({
        id: period.id,
        expectedVersion: 1,
        status: 'cancelled',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  } finally {
    await context.close();
  }
});
