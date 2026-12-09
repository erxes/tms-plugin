import { expect, test } from '@playwright/test';
import { at, seeded, tourOf, watch } from './helpers.ts';

// The tours page: filters in the address, kept on the way back, one by one or all at once.

test('filters the catalogue by destination, type and words, and drops each filter on its own', async ({
  page,
}) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const lake = tourOf(gobi, 'lake');
  const dunes = tourOf(gobi, 'dunes');

  await page.goto(at(gobi, '/en/tours'));
  await expect(page.getByText('3 tours')).toBeVisible();
  const filters = page.getByRole('complementary', { name: 'Filters' });

  await filters.getByLabel('Destination').selectOption('Khuvsgul');
  await expect(page).toHaveURL(/destination=Khuvsgul/);
  await expect(page.getByText('1 tour', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: lake.en })).toBeVisible();
  await expect(page.getByRole('link', { name: dunes.en })).toHaveCount(0);

  // The filtered address is a page of its own: shared, reloaded, gone back to.
  await page.reload();
  await expect(page.getByRole('link', { name: lake.en })).toBeVisible();
  await page.getByRole('link', { name: 'Khuvsgul Remove this filter' }).click();
  await expect(page).toHaveURL(at(gobi, '/en/tours'));
  await page.goBack();
  await expect(page).toHaveURL(/destination=Khuvsgul/);

  await page.getByRole('searchbox', { name: 'Search tours' }).fill('eagle');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/search=eagle/);
  await expect(page.getByRole('heading', { name: 'No tours match these filters' })).toBeVisible();
  await page.getByRole('link', { name: 'Clear all' }).first().click();
  await expect(page.getByText('3 tours')).toBeVisible();
  expect(problems).toEqual([]);
});

test('shows only tours with seats, and only what the catalogue has values for', async ({
  page,
}) => {
  const { gobi, steppe } = seeded();

  await page.goto(at(gobi, '/en/tours?available=true'));
  await expect(page.getByRole('link', { name: tourOf(gobi, 'altai').en })).toHaveCount(0);
  await expect(page.getByRole('link', { name: tourOf(gobi, 'dunes').en })).toBeVisible();

  // Steppe sells only inbound tours: there is nothing to choose between, so no such filter.
  await page.goto(at(steppe, '/en/tours'));

  const filters = page.getByRole('complementary', { name: 'Filters' });

  await expect(filters.getByLabel('Travel', { exact: true })).toHaveCount(0);
  await expect(filters.getByLabel('Destination')).toBeVisible();
});

test('on a phone, filters open in a drawer that closes on Escape and applies on request', async ({
  page,
}) => {
  const { gobi } = seeded();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at(gobi, '/mn/tours'));
  await page.getByRole('button', { name: 'Шүүлтүүр' }).click();

  const drawer = page.getByRole('dialog', { name: 'Шүүлтүүр' });

  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: 'Шүүлтүүр' }).click();
  await drawer.getByLabel('Аяллын төрөл').selectOption('Culture');
  await drawer.getByRole('button', { name: 'Аялал харах' }).click();
  await expect(page).toHaveURL(/category=Culture/);
  await expect(page.getByRole('link', { name: tourOf(gobi, 'altai').mn })).toBeVisible();
});

test('the menu on a phone opens, closes on Escape, and goes where it says', async ({ page }) => {
  const { gobi } = seeded();

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(at(gobi, '/mn'));

  const button = page.getByRole('button', { name: 'Цэс' });

  await button.click();
  await expect(page.getByRole('dialog', { name: 'Цэс' })).toBeVisible();
  // Nothing in the open menu is wider than the phone.
  expect(
    await page
      .getByRole('dialog', { name: 'Цэс' })
      .evaluate(
        (menu) =>
          [...menu.querySelectorAll('*')].filter(
            (el) =>
              el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible',
          ).length,
      ),
  ).toBe(0);
  expect(
    await page
      .getByRole('dialog', { name: 'Цэс' })
      .evaluate((menu) => menu.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(320);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Цэс' })).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole('dialog', { name: 'Цэс' }).getByRole('link', { name: 'Чиглэлүүд' }).click();
  await expect(page).toHaveURL(at(gobi, '/mn/destinations'));
  await expect(page.getByRole('dialog', { name: 'Цэс' })).toBeHidden();
});
