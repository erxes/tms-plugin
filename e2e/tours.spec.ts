import { expect, expectRefused, seeSettings, test, unique } from './fixtures.ts';
import { act, openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a member creates a tour, and picks its currency instead of getting the first one', async ({
  page,
  pluginURL,
  tms,
}) => {
  const name = `Алтайн аялал ${unique()}`;

  await seeSettings(page, pluginURL, { defaultCurrency: null });
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await page.getByRole('spinbutton', { name: 'Өдөр' }).fill('3');

  const currency = page.getByRole('button', { name: /^Валют/ });

  await expect(currency).toContainText('Нэгийг сонгох');
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();
  await expect(page.getByText('Нэгийг сонгох').last()).toBeVisible();
  expect((await tms.tours.list({ search: name })).items).toEqual([]);

  await currency.click();
  await page.getByPlaceholder('Хайх').fill('MNT');
  await page.getByRole('option', { name: /MNT/ }).click();
  await page.getByRole('button', { name: 'Аялал үүсгэх' }).click();

  // The new tour opens in the builder, on its basic information.
  await expect(page).toHaveURL(/\/tms\/tours\/[\w-]+\/builder$/);
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(name);

  await expect
    .poll(async () => (await tms.tours.list({ search: name })).items)
    .toMatchObject([{ name, durationDays: 3, currency: 'MNT', status: 'draft' }]);
});

test('a member prices a tour, publishes it, duplicates it and archives it', async ({
  page,
  tms,
  errors,
}) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Тэрэлжийн аялал ${code}`,
    durationDays: 1,
    market: 'domestic',
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Тэрэлж' }] });
  await tms.itineraries.publish({ id: draft.id });
  await page.goto(`/tms/tours/${tour.id}`);

  await openTab(page, 'Үнэ');
  await expect(page.getByText('Үнэ алга')).toBeVisible();
  // The price is made in the side panel, which then shows it.
  await page.getByRole('button', { name: 'Шинэ үнэ' }).click();
  await page.getByRole('spinbutton', { name: 'Үнэ' }).fill('250000');
  await page.getByRole('button', { name: 'Үнэ нэмэх' }).click();
  await expect
    .poll(async () => tms.prices.list({ tourId: tour.id }))
    .toMatchObject([{ passengerType: 'adult', amount: 25_000_000 }]);
  await expect(page.getByText('Насанд хүрэгч · MNT 250,000.00')).toBeVisible();
  await page.goto(`/tms/tours/${tour.id}`);

  // Without a description the tour can't be published, and the member is told why.
  await act(page, 'Нийтлэх');
  await expect(page.getByText('Нийтлэхийн тулд аялалд дутуу: тайлбар')).toBeVisible();
  expectRefused(errors, 409);

  // The description is written in place.
  await page.getByRole('button', { name: /^Тайлбар/ }).click();
  const description = page.getByRole('dialog', { name: 'Тайлбар' }).getByRole('textbox');

  await description.fill('Тэрэлжийн байгалийн цогцолборт газраар нэг өдөр.');
  await description.press('Enter');
  await expect
    .poll(async () => (await tms.tours.get({ id: tour.id })).description)
    .toBe('Тэрэлжийн байгалийн цогцолборт газраар нэг өдөр.');

  await act(page, 'Нийтлэх');
  await expect(page.getByText('Нийтэлсэн').first()).toBeVisible();

  await act(page, 'Хуулбарлах');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(`${tour.name} (хуулбар)`);
  await page.getByRole('button', { name: 'Хуулбарлах' }).click();
  await expect
    .poll(async () => (await tms.tours.list({ search: `${tour.name} (хуулбар)` })).items)
    .toMatchObject([{ status: 'draft', currency: 'MNT' }]);

  const [copy] = (await tms.tours.list({ search: `${tour.name} (хуулбар)` })).items;

  if (!copy) throw new Error('Missing duplicate tour');

  await expect(page).toHaveURL(`/tms/tours/${copy.id}`);
  await page.goto(`/tms/tours/${tour.id}`);
  await act(page, 'Архивлах');
  await expect(page.getByText('Архивласан').first()).toBeVisible();
  expect((await tms.tours.get({ id: tour.id })).status).toBe('archived');
});

test('what a member types in a new tour stays when the settings arrive late', async ({
  page,
  pluginURL,
}) => {
  const name = `Хөвсгөлийн аялал ${unique()}`;

  // The organisation's currency answers only after the member has typed.
  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' }, 3000);
  await page.goto('/tms/tours');
  await page.getByRole('button', { name: 'Шинэ аялал' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);

  // The currency fills in from the settings, and the name stays.
  await expect(page.getByRole('button', { name: /^Валют/ })).toContainText('MNT');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(name);
});

test('tour rows open the full page or builder and keep their channel', async ({ page, tms }) => {
  const tour = await tms.tours.create({
    name: `Тал ${unique()}`,
    durationDays: 2,
    currency: 'MNT',
  });

  const channel = await tms.channels.create({ name: `Суваг ${unique()}`, kind: 'agent' });
  await tms.listings.save({ channelId: channel.id, tourId: tour.id });
  const filter = `?channel=${channel.id}`;
  const list = `/tms/tours${filter}`;
  const detail = `/tms/tours/${tour.id}${filter}`;
  const builder = `/tms/tours/${tour.id}/builder${filter}`;
  const row = page.getByRole('row').filter({ hasText: tour.name });
  const actions = row.getByRole('button', { name: 'Үйлдэл', exact: true });
  const build = page.getByRole('link', { name: 'Аялал бүтээгчийг нээх', exact: true });

  await page.goto(list);
  await row.getByText(tour.name, { exact: true }).click();
  await expect(page).toHaveURL(detail);
  await expect(build).toHaveAttribute('href', builder);
  await expect(page.getByRole('button', { name: 'Хажуугийн самбарт нээх' })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await expect(page).toHaveURL(detail);
  await page.reload();
  await build.click();
  await expect(page).toHaveURL(builder);
  await page.getByRole('link', { name: 'Аяллыг нээх', exact: true }).click();
  await expect(page).toHaveURL(detail);
  await page.goto(list);
  await actions.click();
  await page.getByText('Аялал бүтээгчийг нээх', { exact: true }).click();
  await expect(page).toHaveURL(builder);
  await expect(page.getByRole('textbox', { name: 'Нэр', exact: true })).toHaveValue(tour.name);
  await page.goBack();
  await expect(page).toHaveURL(list);
  await actions.click();
  await page.getByText('Аяллыг нээх', { exact: true }).click();
  await expect(page).toHaveURL(detail);
  await expect(build).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Харагдац', exact: true }).click();
  await page.getByRole('button', { name: 'Жагсаалт', exact: true }).click();
  await page.keyboard.press('Escape');
  const item = page.getByRole('listitem').filter({ hasText: tour.name });
  await expect(item.getByRole('checkbox')).toHaveCount(0);
  await item.getByRole('button', { name: tour.name, exact: true }).click();
  await expect(page).toHaveURL(detail);
});

test('a departure links to the full tour page', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 3);
  const tour = await tms.tours.get({ id: departure.tourId });

  await page.goto(`/tms/departures/${departure.id}`);
  await page.getByRole('button', { name: tour.name, exact: true }).click();
  await expect(page).toHaveURL(`/tms/tours/${tour.id}`);
  await expect(page.getByRole('link', { name: 'Аялал бүтээгчийг нээх' })).toBeVisible();
});

test('a tour panel link resolves to the full tour page', async ({ page, tms }) => {
  const tour = await tms.tours.create({
    name: `Тал ${unique()}`,
    durationDays: 1,
    currency: 'MNT',
  });

  await page.goto(`/tms/tours?panel=/detail/tms:tour/${tour.id}`);
  await expect(page).toHaveURL(`/tms/tours/${tour.id}`);
  await expect(page.getByRole('link', { name: 'Аялал бүтээгчийг нээх' })).toBeVisible();
});
