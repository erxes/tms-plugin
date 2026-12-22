import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a member adds a vehicle with its seats, and sees the departures it is assigned to', async ({
  page,
  tms,
}) => {
  const name = `Хюндай Каунти ${unique()}`;
  const departure = await openDeparture(tms, 4);

  await page.goto('/tms/resources');
  await page.getByRole('button', { name: 'Шинэ нөөц' }).first().click();
  await page.getByRole('combobox', { name: /^Төрөл/ }).click();
  await page.getByRole('option', { name: 'Тээврийн хэрэгсэл' }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await page.getByRole('spinbutton', { name: 'Суудал' }).fill('22');
  await page.getByRole('textbox', { name: 'Үнэмлэх' }).fill('1234 УБА');
  await page.getByRole('button', { name: 'Нөөц үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.resources.list({ search: name })).items)
    .toMatchObject([{ name, type: 'vehicle', capacity: 22, license: '1234 УБА' }]);

  const [vehicle] = (await tms.resources.list({ search: name })).items;

  await openTab(page, 'Томилгоо');
  await expect(page.getByText('Ямар ч хуваарьт томилоогүй')).toBeVisible();

  await tms.assignments.assign({ departureId: departure.id, resourceId: vehicle?.id ?? '' });
  await page.reload();
  await openTab(page, 'Томилгоо');
  await expect(page.getByText(departure.code).first()).toBeVisible();
  await expectAccessible(page);
});

test('a guide on the team keeps the skills typed before the member was picked', async ({
  page,
  api,
  tms,
}) => {
  // The member picker shows the owner by their full name, whoever set the database up.
  const owner = (await api.auth.me()).user.fullName ?? '';

  expect(owner).not.toBe('');

  // A member is one resource at most, so free the owner from the guide an earlier run made.
  for (const guide of (await tms.resources.list({ search: owner })).items) {
    await tms.resources.update({ id: guide.id, userId: null, name: `Хуучин хөтөч ${unique()}` });
  }

  await page.goto('/tms/resources');
  await page.getByRole('button', { name: 'Шинэ нөөц' }).first().click();
  const skills = page.getByRole('textbox', { name: 'Ур чадвар' });

  // Each skill is a tag, added with Enter.
  for (const skill of ['Морь', 'Уулын аялал']) {
    await skills.fill(skill);
    await skills.press('Enter');
  }

  const member = page.getByRole('button', { name: /^Багийн гишүүн/ });

  await expect(member).toHaveText('Гишүүн сонгох');
  await member.click();
  await page.getByRole('option', { name: owner }).click();

  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(owner);
  await expect(page.getByText('Уулын аялал', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Нөөц үүсгэх' }).click();
  await expect
    .poll(async () => (await tms.resources.list({ search: owner })).items)
    .toMatchObject([{ type: 'guide', skills: ['Морь', 'Уулын аялал'] }]);
});

test('a member can search and clear the optional currency in resource details', async ({
  page,
  tms,
}) => {
  const { id } = await tms.resources.create({
    type: 'guide',
    name: `Хөтөч ${unique()}`,
    currency: 'MNT',
  });

  await page.goto(`/tms/resources/${id}`);
  await page.getByRole('button', { name: 'Валют MNT', exact: true }).click();
  await page.getByPlaceholder('Хайх', { exact: true }).fill('EUR');
  await page.getByRole('option', { name: 'EUR', exact: true }).click();
  const currency = async () => (await tms.resources.get({ id })).currency;
  await expect.poll(currency).toBe('EUR');
  await page.reload();
  await page.getByRole('button', { name: 'Валют EUR', exact: true }).click();
  await page.getByRole('option', { name: 'Байхгүй', exact: true }).click();
  await expect.poll(currency).toBeNull();
  await expect(page.getByRole('button', { name: 'Валют Байхгүй', exact: true })).toBeVisible();
  await expect(page.getByText('Өдрийн хөлсөнд валют хэрэгтэй')).toBeVisible();
  await tms.resources.update({ id, costRate: 150000, currency: 'MNT' });
  await page.reload();
  await page.getByRole('button', { name: 'Валют MNT', exact: true }).click();
  await expect(page.getByRole('option', { name: 'EUR', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Байхгүй', exact: true })).toHaveCount(0);
});

test('the team picker includes members after the first page', async ({ page, api }) => {
  const owner = (await api.auth.me()).user.fullName ?? '';
  expect(owner).not.toBe('');
  await api.users.invite({
    email: `new-${unique()}@example.test`,
    password: 'Staff-member-pass-1',
    fullName: 'New team member',
    role: 'member',
  });

  // One newer member fills the first page. All later requests follow real core cursors.
  let paged = false;
  await page.route('**/core/v1/users?*', async (route) => {
    const url = new URL(route.request().url());

    if (url.searchParams.get('status') === 'active' && !url.searchParams.has('cursor')) {
      url.searchParams.set('limit', '1');
      paged = true;
    }

    await route.continue({ url: url.href });
  });
  await page.goto('/tms/resources');
  await page.getByRole('button', { name: 'Шинэ нөөц' }).first().click();
  await page.getByRole('button', { name: /^Багийн гишүүн/ }).click();
  await page.getByRole('option', { name: owner }).click();
  expect(paged).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toHaveValue(owner);
});
