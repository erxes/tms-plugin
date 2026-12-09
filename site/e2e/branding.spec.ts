import { expect, type Page, test } from '@playwright/test';
import { at, seeded, watch } from './helpers.ts';
import { office, openDate } from './staff.ts';
import { officeBrowser } from './staffWeb.ts';

// Gobi's owner rebrands the website in TMS › Settings › Website: saves a draft, previews it on
// the website, then publishes it. Visitors see nothing until the publish, and Steppe's website
// never changes. It runs after the light and dark projects, whose specs read Gobi's first brand.

const NEW_COLOUR = '#6d28d9';

// Both tests publish Gobi's website: one after the other.
test.describe.configure({ mode: 'serial' });

const brandOf = (page: Page) =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
  );

test('the owner previews, then publishes, a new brand; only their website changes', async ({
  browser,
  page,
}) => {
  const { gobi, steppe } = seeded();
  const headline = `Говийн шинэ аялал ${Date.now().toString(36)}`;
  const ownerBrowser = await officeBrowser(browser);
  const staff = await ownerBrowser.newPage();
  const problems = watch(page);

  await page.goto(at(steppe, '/en'));
  const steppeBrand = await brandOf(page);

  // The owner edits the draft in TMS, in English.
  await staff.goto(`/tms/settings/site?channel=${gobi.channelId}`);
  await staff
    .getByRole('group', { name: 'Headline', exact: true })
    .getByRole('textbox', { name: 'Mongolian' })
    .fill(headline);
  await staff.getByRole('textbox', { name: 'Main colour' }).fill(NEW_COLOUR);
  await staff.getByRole('button', { name: 'Save draft' }).click();
  await expect(staff.getByText('Website draft saved. Preview it, then publish.')).toBeVisible();

  // The preview opens on the website, for the owner's browser alone.
  const [preview] = await Promise.all([
    ownerBrowser.waitForEvent('page'),
    staff.getByRole('button', { name: 'Preview' }).click(),
  ]);

  await preview.waitForURL(at(gobi, '/mn'));
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText(headline);
  await expect(preview.getByText('Урьдчилан харж байна')).toBeVisible();
  expect(await brandOf(preview)).toBe(NEW_COLOUR);

  // Visitors still see the published website.
  await page.goto(at(gobi, '/mn'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Говь руу хамтдаа');
  expect(await brandOf(page)).toBe('#9a3412');

  await staff.getByRole('button', { name: 'Publish' }).click();
  await staff.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
  await expect(staff.getByText('Published. Visitors see it within a minute.')).toBeVisible();

  // The website keeps the published version for 20 seconds: then visitors see the new one.
  await expect(async () => {
    await page.goto(at(gobi, '/mn'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(headline, { timeout: 1000 });
  }).toPass({ timeout: 45_000, intervals: [2000] });
  expect(await brandOf(page)).toBe(NEW_COLOUR);
  await expect(page.getByText('Урьдчилан харж байна')).toHaveCount(0);

  // Steppe's website is as it was.
  await page.goto(at(steppe, '/en'));
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(headline);
  await expect(page.getByText(headline)).toHaveCount(0);
  expect(await brandOf(page)).toBe(steppeBrand);

  // The owner ends the preview: the browser sees what visitors see.
  await preview.goto(at(gobi, '/site-preview/end'));
  await expect(preview.getByText('Урьдчилан харж байна')).toHaveCount(0);

  expect(problems).toEqual([]);
  await ownerBrowser.close();
});

test('a featured tour taken off sale leaves the home page, and the owner is told which', async ({
  browser,
  page,
}) => {
  const { gobi } = seeded();
  const staff = await office(gobi);
  const channelId = gobi.channelId;
  const name = `Featured dunes ${Date.now().toString(36)}`;

  // A new tour on sale on the website, featured first on the home page.
  const tour = await staff.tms.tours.create({
    code: `F${Date.now().toString(36)}`.toUpperCase(),
    name,
    contentLanguage: 'en',
    durationDays: 3,
    market: 'domestic',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    currency: 'MNT',
    description: 'Three days among the dunes.',
  });

  const itinerary = await staff.tms.itineraries.createDraft({ tourId: tour.id });

  await staff.tms.itineraries.saveDays({
    id: itinerary.id,
    days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Dunes day ${dayNumber}` })),
  });
  await staff.tms.itineraries.publish({ id: itinerary.id });
  await staff.tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 50_000_000 });
  await staff.tms.tours.setStatus({ id: tour.id, status: 'published' });
  await openDate(staff, tour.id, 6);
  await staff.tms.listings.save({ channelId, tourId: tour.id });

  const { draft } = await staff.tms.website.get({ channelId });

  await staff.tms.website.save({
    channelId,
    draft: { ...draft, featuredTourIds: [tour.id, ...draft.featuredTourIds] },
  });
  await staff.tms.website.publish({ channelId });

  const featured = page.getByRole('region', { name: 'Featured tours' });

  await expect(async () => {
    await page.goto(at(gobi, '/en'));
    await expect(featured.getByText(name)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 45_000, intervals: [2000] });

  // The office takes it off the website's channel: visitors no longer see it.
  const listing = (await staff.tms.listings.list({ channelId })).find(
    (one) => one.tourId === tour.id,
  );

  await staff.tms.listings.remove({ id: listing?.id ?? '' });
  await expect(async () => {
    await page.goto(at(gobi, '/en'));
    await expect(featured.getByText(name)).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 45_000, intervals: [2000] });

  // Settings › Website names it, and lets the owner take it off.
  const desk = await officeBrowser(browser);
  const settings = await desk.newPage();

  await settings.goto(`/tms/settings/site?channel=${channelId}`);
  await expect(settings.getByText('Featured tours no longer on sale')).toBeVisible();
  await expect(settings.getByText(`Visitors don’t see ${name}.`, { exact: false })).toBeVisible();
  await settings.getByRole('checkbox', { name: `${name} (no longer on sale)` }).click();
  await settings.getByRole('button', { name: 'Save draft' }).click();
  await settings.getByRole('button', { name: 'Publish' }).click();
  await settings.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
  await expect(settings.getByText('Featured tours no longer on sale')).toHaveCount(0);
  await desk.close();
});
