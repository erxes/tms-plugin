import { expect, expectAccessible, test } from './fixtures.ts';

// Every page Tours' sidebar lists, and Settings from its footer.
const PAGES = [
  'overview',
  'tours',
  'departures',
  'operations',
  'enquiries',
  'calendar',
  'bookings',
  'resources',
  'suppliers',
  'channels',
  'reports',
  'settings',
];

// Sidebar pages the loop below doesn't open: MTO's pages are MTO's own, in a frame.
const OTHER_PAGES = [
  'mto',
  'mto/guides',
  'mto/teachers',
  'mto/drivers',
  'mto/chefs',
  'mto/jobs',
  'mto/news',
];

test('the sidebar lists every page the owner may open', async ({ page, errors }) => {
  await page.goto('/tms/overview');
  await page.locator('a[href="/tms/overview"]').first().waitFor({ state: 'visible' });

  const listed = await page
    .locator('a[href^="/tms/"]')
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href') ?? ''));

  expect(new Set(listed)).toEqual(
    new Set([...PAGES, ...OTHER_PAGES].map((path) => `/tms/${path}`)),
  );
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
