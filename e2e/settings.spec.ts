import { expect, expectAccessible, expectRefused, test, unique } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a member changes the booking prefix and the deposit, and a wrong value is marked in Mongolian [${colorScheme}]`, async ({
    page,
    tms,
  }) => {
    const before = await tms.settings.get();

    await page.emulateMedia({ colorScheme });
    await page.goto('/tms/settings/sales');

    const deposit = page.getByRole('textbox', { name: 'Урьдчилгаа' });
    const save = page.getByRole('button', { name: 'Тохиргоо хадгалах' });

    // A deposit over 100% is marked, the field takes the focus, and nothing is saved.
    await deposit.fill('150');
    await save.click();
    await expect(page.getByText('0-ээс 100 хүртэлх бүхэл хувь оруулна уу')).toBeVisible();
    await expect(deposit).toBeFocused();
    expect((await tms.settings.get()).paymentTerms).toEqual(before.paymentTerms);
    await deposit.fill('30');

    // Another page of the same form keeps the deposit while the member types the prefix there.
    await page.getByRole('link', { name: 'Захиалгын дугаар' }).first().click();
    await expect(page).toHaveURL('/tms/settings/bookings');

    const prefix = page.getByRole('textbox', { name: 'Угтвар' });

    // The prefix is typed in capitals whatever the member types.
    await prefix.fill('tour');
    await expect(prefix).toHaveValue('TOUR');
    await expectAccessible(page);
    await save.click();

    await expect(page.getByText('Тохиргоо хадгалагдлаа')).toBeVisible();
    expect(await tms.settings.get()).toMatchObject({
      bookingPrefix: 'TOUR',
      paymentTerms: { depositKind: 'percent', deposit: 30 },
    });

    // Put back what the other specs book with.
    await tms.settings.update({
      bookingPrefix: before.bookingPrefix,
      paymentTerms: before.paymentTerms,
    });
  });
}

test('settings open their first section, with grouped sidebar links and the way back', async ({
  page,
}) => {
  await page.goto('/tms/overview');
  await page.getByRole('link', { name: 'Тохиргоо', exact: true }).click();
  await expect(page).toHaveURL('/tms/settings/general');
  await expect(page.getByRole('link', { name: 'Бүх тохиргоо', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Вэбсайтын API', exact: true })).toHaveAttribute(
    'href',
    '/tms/settings/website',
  );

  for (const group of [
    'Ерөнхий',
    'Аялал',
    'Захиалга',
    'Мөнгө',
    'Үйл ажиллагаа',
    'Хандалт ба холболт',
  ]) {
    await expect(page.getByText(group, { exact: true }).first()).toBeVisible();
  }

  await expectAccessible(page);

  // The root redirect replaces its entry, so Back returns to Tours.
  await page.goBack();
  await expect(page).toHaveURL('/tms/overview');

  for (const path of ['/tms/settings', '/tms/settings/']) {
    await page.goto(path);
    await expect(page).toHaveURL('/tms/settings/general');
    await expect(page.getByRole('link', { name: 'Бүх тохиргоо', exact: true })).toHaveCount(0);
  }

  await page.getByRole('link', { name: 'Аялал руу буцах' }).click();
  await expect(page).toHaveURL('/tms/overview');
});

test('the Receipts page has how receipts print, with the way to eBarimt’s setup', async ({
  page,
}) => {
  await page.goto('/tms/settings/receipts');

  await expect(page.getByText('Баримт', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'И-баримт тохируулах' })).toHaveAttribute(
    'href',
    '/settings/integrations/ebarimt',
  );
  // It saves on its own: no Save bar while nothing else changed.
  await expect(page.getByRole('button', { name: 'Тохиргоо хадгалах' })).toHaveCount(0);
  await expectAccessible(page);
});

test('a channel gets its own payment accounts on Payments, saved at once and ordered by the arrows only, and goes back to the Tours default', async ({
  page,
  api,
  tms,
}) => {
  const first = `Карт ${unique()}`;
  const second = `QPay ${unique()}`;
  const card = await api.integrations.connect({ key: 'test', name: first, keys: {} });
  const qpay = await api.integrations.connect({ key: 'test', name: second, keys: {} });
  const channel = await tms.channels.create({ name: `Вэбсайт ${unique()}` });
  const tours = await tms.settings.payments({});
  const own = () => tms.settings.payments({ channelId: channel.id });

  await page.goto(`/tms/settings/payments?channel=${channel.id}`);
  await expect(page.getByRole('button', { name: /Суваг солих/ })).toContainText(channel.name);
  await expect(page.getByText('Аяллын үндсэн тохиргоог ашиглана')).toBeVisible();
  // It saves at once: no Save bar.
  await expect(page.getByRole('button', { name: 'Тохиргоо хадгалах' })).toHaveCount(0);
  await expectAccessible(page);

  const ownSwitch = page.getByRole('switch', { name: 'Өөрийн тохиргоо' });

  await ownSwitch.click();
  await expect(page.getByText('Сонгоогүй бол аяллын үндсэн тохиргоо.')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Тохиргоо › Интеграц хэсэгт удирдах' }),
  ).toHaveAttribute('href', '/settings/integrations');

  const rows = page.getByRole('listitem').filter({ has: page.getByRole('checkbox') });
  const row = (name: string) => rows.filter({ hasText: name });

  const places = async () => {
    const texts = await rows.allTextContents();

    return [first, second].map((name) => texts.findIndex((text) => text.includes(name)));
  };

  const before = await places();

  // Ticked in quick succession, the later one first: no row moves, and each shows its place.
  await row(second).getByRole('checkbox').check();
  await row(first).getByRole('checkbox').check();
  await expect.poll(async () => (await own()).gatewayIds).toEqual([qpay.id, card.id]);
  expect(await places()).toEqual(before);
  await expect(row(second).getByText('1', { exact: true })).toBeVisible();
  await expect(row(first).getByText('2', { exact: true })).toBeVisible();
  await expectAccessible(page);

  // Only the arrows change the order, and the rows stay put.
  await page.getByRole('button', { name: `Дээш зөөх: ${first}` }).click();
  await expect.poll(async () => (await own()).gatewayIds).toEqual([card.id, qpay.id]);
  expect(await places()).toEqual(before);
  await expect(row(first).getByText('1', { exact: true })).toBeVisible();

  // Off again: the channel uses the Tours default, which stayed as it was.
  await ownSwitch.click();
  await expect.poll(async () => (await own()).gatewayIds).toEqual([]);
  await expect(page.getByText('Аяллын үндсэн тохиргоог ашиглана')).toBeVisible();
  expect((await tms.settings.payments({})).gatewayIds).toEqual(tours.gatewayIds);

  // All channels is the Tours default, with no channel in the address.
  await page.getByRole('button', { name: /Суваг солих/ }).click();
  await page.getByRole('menuitemradio', { name: 'Бүх суваг', exact: true }).click();
  await expect(page).toHaveURL('/tms/settings/payments');
  await expect(page.getByRole('switch', { name: 'Өөрийн тохиргоо' })).toHaveCount(0);

  await api.integrations.remove({ key: 'test', id: card.id });
  await api.integrations.remove({ key: 'test', id: qpay.id });
});

test('the Bank transfer card saves the account once every field is filled, and a channel gets its own', async ({
  page,
  tms,
}) => {
  const before = await tms.settings.payments({});
  const routing = { gatewayIds: before.gatewayIds, ebarimtId: before.ebarimtId };
  const stored = async () => (await tms.settings.payments({})).bankTransfer;
  const channel = await tms.channels.create({ name: `Банк ${unique()}` });

  await tms.settings.setPayments({ ...routing, bankTransfer: null });
  await page.goto('/tms/settings/payments');
  await expect(page.getByText('Банкны шилжүүлэг', { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      'Харилцагч энэ дансанд шилжүүлнэ; мөнгө орж ирэхэд ажилтан төлбөрийг баталгаажуулна.',
    ),
  ).toBeVisible();

  // Offered with empty fields: each is marked, and nothing is saved yet.
  await page.getByRole('switch', { name: 'Санал болгох' }).click();
  await expect(page.getByText('Банкны шилжүүлэг санал болгоход шаардлагатай.')).toHaveCount(3);
  await expectAccessible(page);
  expect(await stored()).toBeNull();

  await page.getByRole('combobox', { name: 'Банк' }).click();
  // Exact: "Чингис хаан банк" contains the name too.
  await page.getByRole('option', { name: 'Хаан банк', exact: true }).click();

  // The account number keeps digits only.
  const number = page.getByRole('textbox', { name: 'Дансны дугаар' });

  await number.fill('50 1234-5678');
  await expect(number).toHaveValue('5012345678');
  await page.getByRole('textbox', { name: 'Хүлээн авагч' }).fill('Тал Турс ХХК');
  await page.getByRole('textbox', { name: 'Хүлээн авагч' }).press('Tab');

  await expect.poll(stored).toEqual({
    offered: true,
    bankCode: '050000',
    accountNumber: '5012345678',
    recipient: 'Тал Турс ХХК',
  });
  await expect(page.getByText('Банкны шилжүүлэг санал болгоход шаардлагатай.')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Санал болгох' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Банк' })).toContainText('Хаан банк');
  await expect(page.getByRole('textbox', { name: 'Дансны дугаар' })).toHaveValue('5012345678');

  // A channel shows the card once it uses its own settings, unset until it is filled in.
  await page.goto(`/tms/settings/payments?channel=${channel.id}`);
  await expect(page.getByText('Банкны шилжүүлэг', { exact: true })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Өөрийн тохиргоо' }).click();
  await expect(page.getByText('Энд тохируулаагүй: аяллын үндсэн тохиргоо үйлчилнэ.')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Санал болгох' })).not.toBeChecked();
  await expectAccessible(page);

  await tms.settings.setPayments({ ...routing, bankTransfer: before.bankTransfer });
});

test('the Website page keeps a draft apart from what visitors see, in Mongolian, and refuses an unsafe link', async ({
  page,
  tms,
  errors,
}) => {
  const channel = await tms.channels.create({ name: `Сайт ${unique()}` });
  const headline = `Говь руу хамт ${unique()}`;

  await page.goto(`/tms/settings/site?channel=${channel.id}`);

  // Never published: visitors see the channel's name, and nothing can be published or previewed.
  await expect(page.getByText('Нийтлэгдээгүй', { exact: true })).toBeVisible();
  await expect(page.getByText('Энэ сувагт портал алга тул вэбсайт хаяггүй байна.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Урьдчилан харах' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Нийтлэх' })).toBeDisabled();

  // A blank website gives travellers no way to reach the company and no booking policy: it says so.
  const gaps = page.getByRole('alert').filter({ hasText: 'Аялагчдад дутуу харагдах зүйлс' });

  const noContact = gaps.getByRole('listitem').filter({ hasText: 'Имэйл, утас, хаяг алга' });

  const noPolicy = gaps
    .getByRole('listitem')
    .filter({ hasText: 'үйлчилгээний нөхцөлийн хуудас алга' });

  await expect(noContact).toBeVisible();
  await expect(noPolicy).toBeVisible();
  await page.getByRole('textbox', { name: 'Имэйл' }).fill('hello@gobi.example.test');
  await expect(noContact).toHaveCount(0);
  await page
    .getByRole('textbox', { name: 'Захиалгын бодлого' })
    .fill('https://gobi.example.test/booking');
  await expect(noPolicy).toHaveCount(0);

  await page
    .getByRole('group', { name: 'Гарчиг', exact: true })
    .getByRole('textbox', { name: /^Гарчиг/ })
    .first()
    .fill(headline);
  await page.getByRole('textbox', { name: 'Facebook' }).fill('javascript:alert(1)');
  await page.getByRole('button', { name: 'Ноорог хадгалах' }).click();

  // The API refuses the link, in the member's language; nothing is saved.
  await expect(page.getByText(/https:\/\/ хаяг оруулна уу/).first()).toBeVisible();
  expectRefused(errors, 400);
  expect((await tms.website.get({ channelId: channel.id })).updatedAt).toBeNull();

  await page.getByRole('textbox', { name: 'Facebook' }).fill('https://facebook.example.test/gobi');
  await page.getByRole('button', { name: 'Ноорог хадгалах' }).click();
  await expect(
    page.getByText('Вэбсайтын ноорог хадгалагдлаа. Урьдчилан хараад нийтлээрэй.'),
  ).toBeVisible();

  const saved = await tms.website.get({ channelId: channel.id });

  expect(saved.draft.headline.mn).toBe(headline);
  expect(saved.published).toBeNull();
  await expect(page.getByRole('button', { name: 'Нийтлэх' })).toBeEnabled();

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectAccessible(page);
  }
});
