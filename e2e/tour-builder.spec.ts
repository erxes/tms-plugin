import type { Page } from '@playwright/test';
import type { Client } from '@tms/api';
import { coreClient, expect, expectAccessible, test, unique } from './fixtures.ts';

/** A 1×1 PNG: core takes it as a picture. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: PIXEL });

type Tour = Awaited<ReturnType<Client['tours']['create']>>;

const step = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Аялал бүтээх алхмууд' })
    .getByRole('button', { name: new RegExp(name) })
    .click();

const basics = async (page: Page, tms: Client, tour: Tour) => {
  // Basics: the market publishing needs, saved; a step left unsaved asks first.
  await expect(page.getByRole('heading', { name: 'Үндсэн мэдээлэл' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Жуулчны урсгал' }).click();
  await page.getByRole('option', { name: 'Дотоодын' }).click();
  await expect(page.getByText('Хадгалаагүй өөрчлөлт')).toBeVisible();
  await step(page, 'Чиглэл ба ангилал');
  await expect(page.getByRole('alertdialog')).toContainText('Хадгалахгүйгээр гарах уу?');
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' }).click();
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).market).toBe('domestic');
  await expect(page.getByText('Хадгалаагүй өөрчлөлт')).toBeHidden();
  await expectAccessible(page);
};

const places = async (page: Page, tms: Client, tour: Tour) => {
  // On to places with the button below the step: one picked from the library, one made new in
  // core's panel, each saved at once, in order.
  const tag = unique();
  const gobi = `Говь ${tag}`;
  const town = `Даланзадгад ${tag}`;
  const kind = `Адал явдал ${tag}`;

  await tms.destinations.create({ name: gobi });
  await page
    .getByRole('navigation', { name: 'Өмнөх ба дараагийн алхам' })
    .getByRole('button', { name: 'Дараах: Чиглэл ба ангилал' })
    .click();
  await expect(page.getByRole('heading', { name: 'Чиглэл ба ангилал' })).toBeVisible();
  await page.getByRole('button', { name: 'Сангаас нэмэх' }).click();
  const picker = page.getByRole('dialog', { name: 'Сангаас нэмэх' });

  await picker.getByRole('textbox', { name: 'Хайх' }).fill(tag);
  await picker.getByRole('checkbox', { name: new RegExp(gobi, 'u') }).check();
  await picker.getByRole('button', { name: 'Сонголтыг хэрэглэх' }).click();
  await expect(page.getByRole('row').filter({ hasText: gobi })).toBeVisible();

  await page.getByRole('button', { name: 'Шинэ очих газар' }).click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(town);
  await page.getByRole('button', { name: 'Очих газар нэмэх' }).click();
  await expect
    .poll(async () => (await tms.tours.get({ id: tour.id })).destinations)
    .toEqual([gobi, town]);

  await page.getByRole('button', { name: 'Шинэ аяллын ангилал' }).click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(kind);
  await page.getByRole('button', { name: 'Аяллын ангилал нэмэх' }).click();
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).category).toBe(kind);
  await expect(page.getByRole('row').filter({ hasText: kind })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хаах', exact: true }).click();
};

const content = async (page: Page, tms: Client, tour: Tour) => {
  // Content in the tour's own language, then its English translation.
  await step(page, 'Тайлбар ба агуулга');
  await page.getByRole('textbox', { name: 'Товч тайлбар' }).fill('Элс, хавцал, гэр.');
  await page
    .getByRole('textbox', { name: 'Дэлгэрэнгүй тайлбар' })
    .fill('Хоёр өдрийн говийн аялал.');
  await page.getByRole('textbox', { name: 'Онцлох зүйлс' }).fill('Хонгор элс\nЁлын ам');
  await page.getByRole('button', { name: 'Агуулга хадгалах' }).click();
  await expect
    .poll(async () => tms.tours.get({ id: tour.id }))
    .toMatchObject({ summary: 'Элс, хавцал, гэр.', highlights: ['Хонгор элс', 'Ёлын ам'] });

  await page.getByRole('button', { name: /^Англи/ }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill('Gobi in two days');
  await page.getByRole('textbox', { name: 'Товч тайлбар' }).fill('Dunes, canyons and a ger.');
  await page.getByRole('button', { name: 'Англи орчуулга хадгалах' }).click();
  await expect
    .poll(async () => (await tms.tourContent.listTranslations({ tourId: tour.id }))[0])
    .toMatchObject({ language: 'en', name: 'Gobi in two days' });
  await expectAccessible(page);
};

const pictures = async (page: Page, tms: Client, tour: Tour) => {
  // Pictures: three uploaded to core, the first the cover; the last moved up, then made the cover.
  await step(page, 'Зураг ба медиа');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([picture('a.png'), picture('b.png'), picture('c.png')]);
  await expect(page.getByRole('list', { name: 'Зургууд' }).locator('img')).toHaveCount(3);
  await expect.poll(async () => (await tms.media.list({ tourId: tour.id })).length).toBe(3);

  const [cover, , last] = await tms.media.list({ tourId: tour.id });

  await page.getByRole('button', { name: `${last?.name ?? ''}-г өмнө нь шилжүүлэх` }).click();
  await expect
    .poll(async () => (await tms.media.list({ tourId: tour.id })).map((row) => row.id)[1])
    .toBe(last?.id);
  // Alt text in both languages, each card's Mongolian first; publishing needs the Mongolian.
  const cards = page.getByRole('list', { name: 'Зургууд' }).getByRole('listitem');

  const coverWords = cards.first().getByRole('textbox', { name: 'Орлуулах текст' });
  const allowSave = Promise.withResolvers<void>();

  // Let the first blur save finish after the member has started editing the other language.
  await page.route(
    '**/api/rpc/media/update',
    async (route) => {
      await allowSave.promise;
      await route.continue();
    },
    { times: 1 },
  );

  try {
    await expect(cards.first()).toContainText('Орлуулах текст хэрэгтэй');
    await coverWords.first().fill('Говийн манхан');
    await coverWords.nth(1).fill('Gobi dunes');
  } finally {
    allowSave.resolve();
  }

  await expect(cards.first()).toContainText('Англи дутуу');
  await expect(coverWords.nth(1)).toBeFocused();
  await expect(coverWords.nth(1)).toHaveValue('Gobi dunes');
  await cards.nth(1).getByRole('textbox', { name: 'Орлуулах текст' }).first().fill('Хавцал');
  await cards
    .nth(2)
    .getByRole('checkbox', { name: 'Зөвхөн чимэглэл: орлуулах текст шаардлагагүй' })
    .click();
  await cards.nth(0).getByRole('textbox', { name: 'Тайлбар бичвэр' }).first().click();
  await expect
    .poll(async () =>
      (await tms.media.list({ tourId: tour.id })).map((row) => [
        row.altMn,
        row.altEn,
        row.decorative,
      ]),
    )
    .toEqual([
      ['Говийн манхан', 'Gobi dunes', false],
      ['Хавцал', '', false],
      ['', '', true],
    ]);
  await expect.poll(async () => (await tms.media.list({ tourId: tour.id }))[0]?.id).toBe(cover?.id);
  await expect(cards.first()).toContainText('Тайлбар бүрэн');
};

const itinerary = async (page: Page, tms: Client, tour: Tour) => {
  // The itinerary: two entries on day 1, the second moved first, then published.
  await step(page, 'Өдөр бүрийн маршрут');
  await page.getByRole('button', { name: 'Маршрут эхлүүлэх' }).click();
  await page.getByRole('textbox', { name: 'Гарчиг' }).first().fill('Нисэх');
  await page.getByRole('button', { name: 'Хөтөлбөр нэмэх' }).first().click();
  await page.getByRole('textbox', { name: 'Гарчиг' }).nth(1).fill('Хонгор элс');
  await page.getByRole('button', { name: '1-р өдрийн 2-р хөтөлбөрийг өмнө нь шилжүүлэх' }).click();
  await page.getByRole('textbox', { name: 'Гарчиг' }).nth(2).fill('Ёлын ам');
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();

  // Saving folds the saved days. Open them to add a picture with alt text to day 1.
  await page.getByRole('button', { name: 'Бүх өдрийг дэлгэх' }).click();

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Зураг нэмэх', exact: true }).first().click(),
  ]);

  await chooser.setFiles([picture('day.png')]);

  const dayOne = page.getByRole('list', { name: '1-р өдрийн зургууд' }).getByRole('listitem');

  await expect(dayOne).toHaveCount(1);
  await dayOne.getByRole('textbox', { name: 'Орлуулах текст' }).first().fill('Хонгор элсэн манхан');
  await dayOne
    .getByRole('textbox', { name: 'Тайлбар ба зургийн эх сурвалж' })
    .first()
    .fill('Зураг: туршилтын зохиогч');
  await expect(page.getByRole('button', { name: 'Хувилбар нийтлэх' })).toBeDisabled();
  await page.getByRole('button', { name: 'Өдрүүдийг хадгалах' }).click();
  await expect
    .poll(async () => {
      const [version] = await tms.itineraries.list({ tourId: tour.id });

      return (await tms.dayMedia.list({ itineraryId: version?.id ?? '' })).map((row) => row.altMn);
    })
    .toEqual(['Хонгор элсэн манхан']);
  await page.getByRole('button', { name: 'Хувилбар нийтлэх' }).click();
  await page.getByRole('button', { name: 'Баталгаажуулж нийтлэх' }).click();

  await expect
    .poll(async () => {
      const [version] = await tms.itineraries.list({ tourId: tour.id });

      return version?.status === 'published'
        ? (await tms.itineraries.get({ id: version.id })).days.map((day) => day.title)
        : [];
    })
    .toEqual(['Хонгор элс', 'Нисэх', 'Ёлын ам']);
};

const publish = async (page: Page, tms: Client, tour: Tour) => {
  // The preview, in both languages, then publishing through the checklist.
  await step(page, 'Урьдчилан харах ба нийтлэх');
  const preview = page.getByRole('article', { name: 'Харилцагчид харагдах байдал' });

  await expect(preview).toContainText('Ноорог: нийтэлбэл харагдах байдал');
  await expect(page.getByRole('region', { name: 'Вэб захиалгын бэлэн байдал' })).toContainText(
    'ойролцоогоор 20 секунд',
  );
  await expect(preview.getByRole('heading', { name: tour.name })).toBeVisible();
  await expect(preview.getByText('Хонгор элс').first()).toBeVisible();
  await expect(preview.getByRole('img', { name: 'Хонгор элсэн манхан' })).toBeVisible();
  await page.getByRole('button', { name: 'Англи', exact: true }).click();
  await expect(preview.getByRole('heading', { name: 'Gobi in two days' })).toBeVisible();
  await expect(preview.getByRole('note')).toContainText('Орчуулаагүй талбар');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Нийтлэх', exact: true }).click();
  await page.getByRole('button', { name: 'Баталгаажуулж нийтлэх' }).click();
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).status).toBe('published');
  await expect
    .poll(async () => (await tms.tours.revisions({ id: tour.id })).map((row) => row.version))
    .toEqual([1]);
};

const editPublished = async (page: Page, tms: Client, tour: Tour) => {
  // Saved changes to a published tour wait: the public reads version 1 until they are published.
  await step(page, 'Тайлбар ба агуулга');
  await page.getByRole('textbox', { name: 'Товч тайлбар' }).fill('Шинэчилсэн товч тайлбар.');
  await page.getByRole('button', { name: 'Агуулга хадгалах' }).click();
  await expect(page.getByText('Нийтлээгүй өөрчлөлттэй')).toBeVisible();
  await expect
    .poll(async () => (await tms.tours.revisionState({ id: tour.id })).changed)
    .toEqual(['summary']);

  await step(page, 'Урьдчилан харах ба нийтлэх');
  const preview = page.getByRole('article', { name: 'Харилцагчид харагдах байдал' });

  await expect(preview).toContainText('Шинэчилсэн товч тайлбар.');
  await page.getByRole('button', { name: 'Нийтэлсэн (1-р хувилбар)' }).click();
  await expect(preview).toContainText('Нийтэлсэн 1-р хувилбар');
  await expect(preview).not.toContainText('Шинэчилсэн товч тайлбар.');
  await expectAccessible(page);

  await expect(page.getByRole('button', { name: 'Өөрчлөлтийг нийтлэх' })).toBeDisabled();
  await page.getByRole('button', { name: 'Ноорог', exact: true }).click();
  await page.getByRole('button', { name: 'Өөрчлөлтийг нийтлэх' }).click();
  await page.getByRole('button', { name: 'Баталгаажуулж нийтлэх' }).click();
  await expect
    .poll(async () => (await tms.tours.revisions({ id: tour.id })).map((row) => row.version))
    .toEqual([2, 1]);
  await expect(page.getByText('Нийтлээгүй өөрчлөлттэй')).toBeHidden();
  await page.getByRole('button', { name: '1-р хувилбарыг харах' }).click();
  await expect(preview).toContainText('Өмнөх 1-р хувилбар.');
  await expect(preview).not.toContainText('Шинэчилсэн товч тайлбар.');
  await expect(preview.getByRole('heading', { name: 'Үнэ', exact: true })).toHaveCount(0);
  await expect(preview.getByRole('heading', { name: 'Бүх сувгийн хуваарь' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Нийтэлсэн (2-р хувилбар)' }).click();
  await expect(preview).toContainText('Нийтэлсэн 2-р хувилбар.');
  await expect(preview).toContainText('Шинэчилсэн товч тайлбар.');
  await expect(preview.getByRole('heading', { name: 'Үнэ', exact: true })).toBeVisible();
  expect(await tms.itineraries.list({ tourId: tour.id })).toHaveLength(1);
};

test('a member builds a tour step by step, translates it, adds pictures and publishes it', async ({
  page,
  tms,
}) => {
  test.setTimeout(120_000);

  const code = `TB${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Говь ${code}`,
    durationDays: 2,
    currency: 'MNT',
  });

  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 1_000_000 });
  await page.goto(`/tms/tours/${tour.id}/builder`);

  await basics(page, tms, tour);
  await places(page, tms, tour);
  await content(page, tms, tour);
  await pictures(page, tms, tour);
  await itinerary(page, tms, tour);
  await publish(page, tms, tour);
  await editPublished(page, tms, tour);
});

test('a member who may not change tours sees the builder read-only and is refused', async ({
  api,
  browser,
  baseURL,
  pluginURL,
  tms,
}) => {
  const tour = await tms.tours.create({
    code: `RO${unique()}`.toUpperCase(),
    name: `Хөвсгөл ${unique()}`,
    durationDays: 1,
    currency: 'MNT',
  });

  const email = `staff-${unique()}@example.test`;
  const password = 'Staff-member-pass-1';

  await api.users.invite({ email, password, fullName: 'Staff Member', role: 'member' });

  const context = await browser.newContext({
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL ?? '', localStorage: [{ name: 'erxes:ui:language', value: '"mn"' }] },
      ],
    },
  });

  const staff = coreClient(context.request, baseURL);

  await staff.auth.signIn({ email, password });
  await staff.auth.onboarded({ language: 'mn' });

  const page = await context.newPage();

  await page.goto(`/tms/tours/${tour.id}/builder`);
  await expect(page.getByRole('note')).toContainText('Та энэ аяллыг харах боломжтой');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toBeDisabled();
  // Selects and the form's buttons are off too, and Save shows no loading state.
  await expect(page.getByRole('combobox', { name: 'Үнийн хэлбэр' })).toHaveAttribute(
    'data-disabled',
    '',
  );
  const save = page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' });
  await expect(save).toBeDisabled();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

  const { token } = await staff.plugins.session({ name: 'tms' });

  const refused = await context.request.post(`${pluginURL}/api/rpc/tours/update`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { json: { id: tour.id, summary: 'Not allowed' } },
  });

  expect(refused.status()).toBe(403);
  expect((await tms.tours.get({ id: tour.id })).summary).toBe('');
  await context.close();
});
