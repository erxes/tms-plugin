import { expect, test } from '@playwright/test';
import { at, seeded, tourOf, watch } from './helpers.ts';

// A tour's page: its published words in the page's language, pictures, days, dates and prices
// as TMS gives them.

test('shows the published tour: words, pictures, days, inclusions, dates and terms', async ({
  page,
}) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const dunes = tourOf(gobi, 'dunes');

  await page.goto(at(gobi, `/en/tours/${dunes.id}`));
  await expect(page.getByRole('heading', { level: 1, name: dunes.en })).toBeVisible();
  await expect(
    page.getByText('Five days of singing dunes, ice canyons and a herding family.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Day by day' })).toBeVisible();
  await expect(page.getByText(/^Day \d$/)).toHaveCount(5);
  await expect(page.getByRole('heading', { name: 'Included', exact: true })).toBeVisible();

  // The dates: on sale with seats, fully booked, and sales closed; never one made up.
  const dates = page.locator('#dates').locator('..');

  await expect(dates.getByText('Seats available')).toHaveCount(2);
  await expect(dates.getByText('Fully booked')).toHaveCount(1);
  await expect(dates.getByText('Sales closed')).toHaveCount(1);
  await expect(dates.getByText('3 seats left')).toBeVisible();

  // The pictures open in a viewer that steps with the arrow keys.
  await page.getByRole('button', { name: 'All 3 pictures' }).click();

  const viewer = page.getByRole('dialog', { name: dunes.en });

  await expect(viewer.getByText('1 of 3')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('2 of 3')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();

  await page.getByRole('tab', { name: 'Cancellation policy' }).click();
  await expect(page.getByText('Cancelled 30 or more days before the start')).toBeVisible();
  expect(problems).toEqual([]);
});

test('shows each day in the page’s language where it is translated, else in the tour’s own', async ({
  page,
}) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const dunes = tourOf(gobi, 'dunes');
  const days = page.locator('#itinerary').locator('..');

  await page.goto(at(gobi, `/en/tours/${dunes.id}`));
  await expect(days.getByText('Ulaanbaatar to Dalanzadgad')).toBeVisible();
  await expect(days.getByText('Fly south in the morning, then drive into the Gobi.')).toBeVisible();
  await expect(days.getByText('Улаанбаатар руу буцах')).toBeVisible();
  await expect(
    page.getByText('Some of this tour is shown in its original language.'),
  ).toBeVisible();

  await page.goto(at(gobi, `/mn/tours/${dunes.id}`));
  await expect(days.getByText('Улаанбаатараас Даланзадгад')).toBeVisible();
  await expect(days.getByText('Ulaanbaatar to Dalanzadgad')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('prices each tour as it is sold: per person, for the whole group, or on request', async ({
  page,
}) => {
  const { gobi, steppe } = seeded();
  const panel = page.getByRole('complementary', { name: 'Price and dates' });

  await page.goto(at(gobi, `/en/tours/${tourOf(gobi, 'dunes').id}`));
  await expect(panel.getByText('₮2,400,000')).toBeVisible();
  await expect(panel.getByText('per person')).toBeVisible();

  await page.goto(at(gobi, `/en/tours/${tourOf(gobi, 'lake').id}`));
  await expect(panel.getByText('₮9,000,000')).toBeVisible();
  await expect(panel.getByText('for the whole group')).toBeVisible();
  await expect(panel.getByText('per person')).toHaveCount(0);

  await page.goto(at(gobi, `/mn/tours/${tourOf(gobi, 'altai').id}`));

  const mongolian = page.getByRole('complementary', { name: 'Үнэ ба хугацаа' });

  await expect(mongolian.getByText('Үнэ хүсэлтээр')).toBeVisible();
  await expect(mongolian.getByText('₮')).toHaveCount(0);

  // Another company's tour in its own currency, never converted.
  await page.goto(at(steppe, `/en/tours/${tourOf(steppe, 'trek').id}`));
  await expect(panel.getByText('$1,299')).toBeVisible();

  // A tour whose only date is full says so beside its price.
  await page.goto(at(steppe, `/en/tours/${tourOf(steppe, 'city').id}`));
  await expect(panel.getByText('Fully booked')).toBeVisible();
});

test('a tour without pictures shows the company’s colours, with nothing to press or read out', async ({
  page,
}) => {
  const { gobi, steppe } = seeded();
  const camp = tourOf(steppe, 'camp');

  await page.goto(at(steppe, `/en/tours/${camp.id}`));
  await expect(page.getByRole('heading', { level: 1, name: camp.en })).toBeVisible();
  await expect(page.getByRole('button', { name: camp.en })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open the pictures' })).toHaveCount(0);
  await expect(page.getByRole('img', { name: camp.en })).toHaveCount(0);

  // A tour with pictures keeps its controls.
  await page.goto(at(gobi, `/en/tours/${tourOf(gobi, 'dunes').id}`));
  await expect(page.getByRole('button', { name: 'Open the pictures' })).toBeVisible();
});

test('a tour another company sells is not found here', async ({ page }) => {
  const { gobi, steppe } = seeded();
  const response = await page.goto(at(steppe, `/en/tours/${tourOf(gobi, 'dunes').id}`));

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'This tour is not on sale' })).toBeVisible();
});
