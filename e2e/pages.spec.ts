import { expect, expectAccessible, test } from './fixtures.ts';

// Every page Tours' sidebar lists, and Settings from its footer.
const PAGES = [
  'overview',
  'tours',
  'departures',
  'operations',
  'enquiries',
  'quotations',
  'calendar',
  'bookings',
  'waitlist',
  'holds',
  'resources',
  'suppliers',
  'payments',
  'channels',
  'reports',
  'settings',
];

test('the sidebar lists every page the owner may open', async ({ page, errors }) => {
  await page.goto('/tms/overview');
  await page.locator('a[href="/tms/overview"]').first().waitFor({ state: 'visible' });

  const listed = await page
    .locator('aside a[href^="/tms/"]')
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href') ?? ''));

  expect(new Set(listed)).toEqual(new Set(PAGES.map((path) => `/tms/${path}`)));
  expect(errors).toEqual([]);
});

for (const path of PAGES) {
  test(`/tms/${path} opens through the sidebar, names itself in Mongolian and passes axe`, async ({
    page,
    errors,
  }) => {
    await page.goto('/tms/overview');

    const link = page.locator(`a[href="/tms/${path}"]`).first();
    const label = (await link.innerText()).trim();

    expect(label).toMatch(/[Ѐ-ӿ]/);
    await link.click();
    await expect(page).toHaveURL(path === 'settings' ? '/tms/settings/general' : `/tms/${path}`);
    await expect(page.locator('header').nth(1)).toContainText(label, { ignoreCase: true });
    await expectAccessible(page);
    expect(errors).toEqual([]);
  });
}

test('promo codes open from Settings and pass axe', async ({ page, errors }) => {
  await page.goto('/tms/overview');
  await page.getByRole('link', { name: 'Тохиргоо', exact: true }).click();
  await page.getByRole('link', { name: 'Промо код', exact: true }).click();
  await expect(page).toHaveURL('/tms/settings/promotions');
  await expect(page.locator('header').nth(1)).toContainText('Промо код');
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
