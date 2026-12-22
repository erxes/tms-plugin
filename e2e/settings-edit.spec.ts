import { picture as tourPicture, openDeparture } from './tours.ts';
import type { Page } from '@playwright/test';
import { coreClient, pluginClient, expect, expectAccessible, test, unique } from './fixtures.ts';

const edit = (page: Page) => page.getByRole('button', { name: 'Засах', exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Хадгалах', exact: true });
const cancel = (page: Page) => page.getByRole('button', { name: 'Цуцлах', exact: true });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Нэр', exact: true });

test('a promo edit saves the discount and keeps the saved tour, dates and limits together', async ({
  page,
  tms,
}, info) => {
  const tour = await tms.tours.create({
    name: 'Тэрэлж ' + unique(),
    currency: 'MNT',
    durationDays: 1,
  });

  const channel = await tms.channels.create({ name: 'Agency ' + unique(), kind: 'agent' });

  const terms = {
    validFrom: '2027-01-02',
    validUntil: '2027-10-15',
    usageLimit: 15,
    perCustomerLimit: 2,
    tourId: tour.id,
    channelId: channel.id,
    currency: 'MNT',
    minSubtotal: 500075,
  };

  const promo = await tms.promotions.create({
    ...terms,
    code: 'SPRING' + unique(),
    name: 'Хавар',
    kind: 'percent',
    percent: 12,
  });

  await page.goto('/tms/settings/promotions/' + promo.id);
  await expect(page.getByText(tour.name, { exact: false })).toBeVisible();
  await page.screenshot({ path: info.outputPath('promo-detail.png') });
  await edit(page).click();
  await expect(page.getByRole('spinbutton', { name: 'Хувь' })).toHaveValue('12');
  await expect(page.getByRole('spinbutton', { name: 'Захиалгын доод дүн' })).toHaveValue('5000.75');
  await nameField(page).fill('Цуцалсан');
  await cancel(page).click();
  await edit(page).click();
  await expect(nameField(page)).toHaveValue('Хавар');
  await page.getByRole('combobox', { name: 'Хөнгөлөлт' }).click();
  await page.getByRole('option', { name: 'Дүнгээр' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Хувь' })).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'Дүн', exact: true }).fill('350.25');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('promo-edit.png') });
  await save(page).click();
  await expect(edit(page)).toBeVisible();
  await expect
    .poll(() => tms.promotions.get({ id: promo.id }))
    .toMatchObject({ ...terms, kind: 'amount', percent: null, amount: 35025, name: 'Хавар' });
  await page.reload();
  await expect(page.getByText('MNT 350.25', { exact: true })).toBeVisible();
  await edit(page).click();
  await page.getByRole('button', { name: /Огноо, аялал ба ашиглах хязгаар/ }).click();
  await expect(page.getByRole('spinbutton', { name: 'Нийт захиалгын тоо' })).toHaveValue('15');
  await expect(page.getByRole('button', { name: new RegExp(tour.name) })).toBeVisible();
});

for (const kind of ['categories', 'destinations']) {
  test(
    kind + ' keep the picture and channel when editing the name and description',
    async ({ page, tms }, info) => {
      const api = kind === 'categories' ? tms.tourCategories : tms.destinations;
      const channel = await tms.channels.create({ name: 'Partner ' + unique(), kind: 'agent' });
      const name = 'Хангай ' + unique();
      const place = await api.create({ name, channelId: channel.id, description: 'Эхний тайлбар' });
      const next = 'Хөвсгөл ' + unique();

      const tour = await tms.tours.create({
        name: 'Аялал ' + unique(),
        durationDays: 1,
        currency: 'MNT',
        ...(kind === 'categories' ? { category: name } : { destinations: [name] }),
      });

      await page.goto('/tms/settings/' + kind + '/' + place.id);
      await expect(page.getByText('Эхний тайлбар')).toBeVisible();
      await edit(page).click();
      await nameField(page).fill(next);
      const more = page.getByRole('button', { name: /Тайлбар ба зургууд/ });
      await more.click();
      const desc = page.getByRole('textbox', { name: 'Тайлбар', exact: true });
      await expect(desc).toHaveValue('Эхний тайлбар');
      await desc.fill('Шинэ тайлбар');
      const picture = page.getByRole('group', { name: 'Зураг' });
      await picture.locator('input[type=file]').setInputFiles(tourPicture('image.png'));
      await expect(picture.locator('img')).toHaveCount(1);
      await expectAccessible(page);
      await page.screenshot({ path: info.outputPath('place-edit.png'), animations: 'disabled' });
      await more.click();
      await save(page).click();
      await expect(edit(page)).toBeVisible();
      await expect
        .poll(() => api.get({ id: place.id }))
        .toMatchObject({
          name: next,
          channelId: channel.id,
          description: 'Шинэ тайлбар',
          imageId: expect.any(String),
        });
      expect(await tms.tours.get({ id: tour.id })).toMatchObject(
        kind === 'categories' ? { category: next } : { destinations: [next] },
      );
      await page.reload();
      await expect(page.getByText('Шинэ тайлбар')).toBeVisible();
      await expect(picture.locator('img')).toHaveCount(1);
      await page.screenshot({ path: info.outputPath('place-detail.png') });
      await edit(page).click();
      await more.click();
      await expect(picture.locator('img')).toHaveCount(1);
      await expect(nameField(page)).toHaveValue(next);
      await nameField(page).fill('Хадгалаагүй');
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(nameField(page)).toHaveValue('Хадгалаагүй');
      await expect(desc).toBeVisible();
      await expect(save(page)).toBeInViewport();
      await page.screenshot({ path: info.outputPath('place-phone.png'), animations: 'disabled' });
      await cancel(page).click();
      await expect(page.getByText('Шинэ тайлбар')).toBeVisible();
      await edit(page).click();
      await expect(nameField(page)).toHaveValue(next);
    },
  );
}

test('the add-on library edits prices in major units and preserves the shared channel', async ({
  page,
  tms,
}, info) => {
  const item = await tms.addonLibrary.create({
    name: 'Морь ' + unique(),
    price: 4550,
    currency: 'USD',
    unit: 'per_booking',
  });

  const channel = await tms.channels.create({ name: 'Website ' + unique(), kind: 'website' });
  await page.goto('/tms/settings/addons/' + item.id + '?channel=' + channel.id);
  await edit(page).click();
  await expect(page.getByRole('spinbutton', { name: 'Үнэ' })).toHaveValue('45.50');
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('72.25');
  await page.getByRole('textbox', { name: 'Тайлбар' }).fill('Цаг авах');
  await page.screenshot({ path: info.outputPath('addon-edit.png') });
  await save(page).click();
  await expect(edit(page)).toBeVisible();
  expect(await tms.addonLibrary.get({ id: item.id })).toMatchObject({
    channelId: null,
    unit: 'per_booking',
    currency: 'USD',
    price: 7225,
    description: 'Цаг авах',
  });
  await page.reload();
  await expect(page.getByText('$72.25', { exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('a viewer sees the saved promo but cannot edit it', async ({
  api,
  baseURL,
  browser,
  tms,
  pluginURL,
}, info) => {
  const suffix = unique();

  const promo = await tms.promotions.create({
    code: 'READ' + suffix,
    name: 'Урамшуулал ' + suffix,
    kind: 'percent',
    percent: 7,
  });

  const { key: role } = await api.roles.create({
    name: 'Viewer ' + suffix,
    permissions: ['tms.tour.view'],
  });

  const credentials = {
    email: 'promo-' + suffix + '@example.test',
    password: 'E2E-promo-reader-1',
  };

  await api.users.invite({ ...credentials, fullName: 'Promo staff', role });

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
    const page = await context.newPage();
    const plugin = await pluginClient(context.request, baseURL, pluginURL);
    await page.goto('/tms/settings/promotions/' + promo.id);
    await expect(page.getByText(promo.name, { exact: true })).toBeVisible();
    await expect(edit(page)).toHaveCount(0);
    await expect(plugin.promotions.update({ id: promo.id, active: false })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await page.screenshot({ path: info.outputPath('read-only.png') });
  } finally {
    await context.close();
  }
});

test('tour price and add-on edits keep the saved limits even when folded', async ({
  page,
  tms,
}, info) => {
  const departure = await openDeparture(tms, 5);
  const channel = await tms.channels.create({ name: 'Partner ' + unique(), kind: 'agent' });

  const limits = {
    tourId: departure.tourId,
    departureId: departure.id,
    channelId: channel.id,
    validFrom: departure.startDate,
    validUntil: departure.startDate,
    minPassengers: 3,
    singleSupplement: 12050,
    label: 'Гэр бүл',
  };

  const rule = await tms.prices.create({ ...limits, passengerType: 'child', amount: 45000 });
  await page.goto('/tms/prices/' + rule.id);
  await edit(page).click();
  const price = page.getByRole('spinbutton', { name: 'Үнэ', exact: true });
  await expect(price).toHaveValue('450.00');
  await price.fill('470.50');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('price-edit.png') });
  await save(page).click();
  await expect(edit(page)).toBeVisible();
  expect(await tms.prices.get({ id: rule.id })).toMatchObject({
    ...limits,
    passengerType: 'child',
    amount: 47050,
  });
  await page.reload();
  await expect(page.getByText('MNT 470.50', { exact: true })).toBeVisible();

  const terms = {
    tourId: departure.tourId,
    dayNumber: 2,
    maxQuantity: 3,
    position: 4,
    active: false,
    description: 'Хөтөч',
  };

  const addon = await tms.addons.create({
    ...terms,
    name: 'Морь',
    unit: 'per_booking',
    price: 34000,
  });

  await page.goto('/tms/tour-addons/' + addon.id);
  await edit(page).click();
  await expect(price).toHaveValue('340.00');
  await nameField(page).fill('Морь унах');
  await price.fill('380.25');
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('tour-addon-edit.png') });
  await save(page).click();
  await expect(edit(page)).toBeVisible();
  expect(await tms.addons.get({ id: addon.id })).toMatchObject({
    ...terms,
    name: 'Морь унах',
    price: 38025,
    unit: 'per_booking',
  });
  await page.reload();
  await expect(page.getByText('MNT 380.25', { exact: true })).toBeVisible();
});
