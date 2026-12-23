import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('switching channels filters the library and keeps new records on the selected channel', async ({
  page,
  tms,
}, result) => {
  const a = await tms.channels.create({ name: 'Web ' + unique(), kind: 'website' });
  const b = await tms.channels.create({ name: 'Partner ' + unique(), kind: 'agent' });
  const name = 'Transfer ' + unique();

  const other = await tms.addonLibrary.create({
    channelId: b.id,
    name: 'Ski ' + unique(),
    currency: 'MNT',
    price: 100,
  });

  await page.goto('/tms/settings/addons?channel=' + a.id);
  await page.getByRole('button', { name: 'Сангийн шинэ нэмэлт үйлчилгээ' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр', exact: true }).fill(name);
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('80');
  await page.getByRole('button', { name: /^Валют/ }).click();
  await page.getByRole('option', { name: /MNT/ }).click();
  await page.getByRole('button', { name: 'Санд нэмэх' }).click();
  await expect
    .poll(async () => (await tms.addonLibrary.list({ search: name })).items)
    .toMatchObject([{ channelId: a.id }]);

  await page.goto('/tms/settings/addons?channel=' + a.id);
  const row = (text: string) => page.getByRole('row').filter({ hasText: text });

  await expect(row(name)).toContainText(a.name);
  await expect(row(other.name)).toHaveCount(0);
  await page.getByRole('button', { name: /Суваг солих/ }).click();
  await page.getByRole('menuitemradio', { name: b.name }).click();
  await expect(row(other.name)).toContainText(b.name);
  await expect(row(name)).toHaveCount(0);
  await page.reload();
  await expect(row(other.name)).toContainText(b.name);
  await page.screenshot({ path: result.outputPath('library.png') });
});

test('a channel deposit stays with the channel and can revert to the shared terms', async ({
  page,
  tms,
}, result) => {
  const terms = {
    depositKind: 'percent',
    deposit: 15,
    balanceDaysBefore: 7,
    installments: 1,
  } as const;

  const a = await tms.channels.create({
    name: 'Web ' + unique(),
    kind: 'website',
    paymentTerms: terms,
  });

  const b = await tms.channels.create({ name: 'Partner ' + unique(), kind: 'agent' });

  const select = async (name: string) => {
    await page.getByRole('button', { name: /Суваг солих/ }).click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  };

  const deposit = page.getByRole('textbox', { name: 'Урьдчилгаа', exact: true });
  const own = page.getByRole('switch', { name: 'Өөрийн тохиргоо' });
  const save = page.getByRole('button', { name: 'Тохиргоо хадгалах' });

  await page.goto('/tms/settings/sales?channel=' + a.id);
  await expect(deposit).toHaveValue('15');
  await expectAccessible(page);
  await deposit.fill('25');
  await select(b.name);
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(deposit).toHaveValue('25');
  await save.click();
  await expect
    .poll(async () => (await tms.channels.get({ id: a.id })).paymentTerms?.deposit)
    .toBe(25);
  await expect(save).toBeDisabled();
  await select(b.name);
  await expect(own).not.toBeChecked();
  await expect(deposit).toBeDisabled();
  await select(a.name);
  await page.reload();
  await expect(deposit).toHaveValue('25');
  await page.screenshot({ path: result.outputPath('sales.png') });
  await own.click();
  await save.click();
  await expect.poll(async () => (await tms.channels.get({ id: a.id })).paymentTerms).toBeNull();
  await expect(own).not.toBeChecked();
});

test('a phone can choose the website channel from either settings page and reload it', async ({
  page,
  tms,
}, result) => {
  const channel = await tms.channels.create({ name: 'A Web ' + unique(), kind: 'website' });
  await page.setViewportSize({ width: 390, height: 844 });

  for (const section of ['site', 'website']) {
    const path = '/tms/settings/' + section;
    await page.goto(path);
    const picker = page.getByRole('combobox', { name: 'Суваг', exact: true });

    await expect(picker).toBeVisible();
    await expect(picker).toContainText('Борлуулалтын суваг сонгох');
    await expectAccessible(page);
    await page.screenshot({ path: result.outputPath(section + '-choose.png') });
    await picker.click();
    await page.getByRole('option', { name: channel.name, exact: true }).click();
    await expect(page).toHaveURL(path + '?channel=' + channel.id);
    await page.reload();
    await expect(page.getByText(channel.name, { exact: true }).first()).toBeVisible();
    await expect(picker).toHaveCount(0);

    if (section === 'site') {
      await expect(page.getByRole('button', { name: 'Ноорог хадгалах' })).toBeVisible();
    } else {
      await expect(page.getByRole('switch', { name: 'Вэбсайтын API идэвхтэй' })).toBeVisible();
    }

    await page.screenshot({ path: result.outputPath(section + '-selected.png') });
  }
});
