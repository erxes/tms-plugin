import { expect, test } from '@playwright/test';
import { unique } from '../../e2e/fixtures.ts';
import { inDays } from '../../e2e/tours.ts';
import { at, seeded } from './helpers.ts';
import { office } from './staff.ts';
import { officeBrowser } from './staffWeb.ts';

const draftTour = async (tms: Awaited<ReturnType<typeof office>>['tms']) => {
  const tour = await tms.tours.create({
    code: `WEB${unique()}`,
    name: `Publication check ${unique()}`,
    contentLanguage: 'en',
    description: 'A synthetic tour for the website publication test.',
    durationDays: 1,
    market: 'domestic',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    currency: 'MNT',
  });

  const itinerary = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({
    id: itinerary.id,
    days: [{ dayNumber: 1, title: 'A day among the dunes' }],
  });
  await tms.itineraries.publish({ id: itinerary.id });
  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 1_000_000 });

  return tour;
};

test('publishing, listing and opening a departure are separate website steps', async ({
  page,
  browser,
}) => {
  const { gobi } = seeded();
  const { tms } = await office(gobi);
  const tour = await draftTour(tms);
  const url = at(gobi, `/en/tours/${tour.id}`);
  const desk = await officeBrowser(browser);
  const staff = await desk.newPage();
  const readiness = staff.getByRole('region', { name: 'Website booking readiness' });
  const builder = `/tms/tours/${tour.id}/builder?step=publish&channel=${gobi.channelId}`;

  try {
    await staff.goto(builder);
    await expect(readiness).toContainText('Publish the tour before dates can be booked');
    await expect(readiness).toContainText('The public catalogue can take about 20 seconds');
    expect((await page.goto(url))?.status()).toBe(404);

    await staff.getByRole('button', { name: 'Publish', exact: true }).click();
    await staff
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Confirm publication', exact: true })
      .click();
    await expect(readiness).toContainText('Publish a listing for this tour');
    expect((await page.goto(url))?.status()).toBe(404);

    await readiness.getByRole('link', { name: 'Open channel listings' }).click();
    await expect(staff).toHaveURL(new RegExp(`/tms/channels/${gobi.channelId}\\?tab=listings`));
    await expect(staff.getByRole('button', { name: 'New listing' })).toBeVisible();

    await tms.listings.save({ tourId: tour.id, channelId: gobi.channelId });

    const departure = await tms.departures.create({
      tourId: tour.id,
      startDate: inDays(40),
      capacity: 6,
    });

    await staff.goto(builder);
    await expect(readiness).toContainText('Published listing on this channel.');
    await expect(readiness).toContainText('No open departure with seats on this channel.');
    expect((await page.goto(url))?.status()).toBe(200);
    await expect(page.getByRole('link', { name: 'Book the next date' })).toHaveCount(0);

    await readiness.getByRole('link', { name: 'Open tour departures' }).click();
    await expect(staff).toHaveURL(new RegExp(`/tms/tours/${tour.id}\\?tab=departures`));
    await expect(staff.getByText(departure.code, { exact: true })).toBeVisible();
    await tms.departures.open({ id: departure.id });

    await staff.goto(builder);
    await expect(readiness).toContainText('An open departure has seats on this website channel.');
    const book = page.getByRole('link', { name: 'Book the next date' });

    // The public catalogue caches the departure list briefly.
    await expect(async () => {
      await page.goto(url);
      await expect(book).toHaveAttribute('href', `/en/book/${departure.id}`, { timeout: 1000 });
    }).toPass({ timeout: 30_000, intervals: [1000] });
    await book.click();
    await expect(page.getByRole('button', { name: 'Hold seats and continue' })).toBeEnabled();
  } finally {
    await desk.close();
  }
});
