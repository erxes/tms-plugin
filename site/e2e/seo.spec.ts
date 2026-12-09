import { expect, test } from '@playwright/test';
import { at, seeded, tourOf } from './helpers.ts';

// What search engines and shared links read.

test('gives each tour page its title, description, picture, address and languages', async ({
  page,
}) => {
  const { gobi } = seeded();
  const dunes = tourOf(gobi, 'dunes');
  const path = `/en/tours/${dunes.id}`;

  await page.goto(at(gobi, path));
  await expect(page).toHaveTitle(`${dunes.en} · Gobi Tours`);

  const head = page.locator('head');

  await expect(head.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /singing dunes/,
  );
  await expect(head.locator('link[rel="canonical"]')).toHaveAttribute('href', at(gobi, path));
  await expect(head.locator('link[hreflang="mn"]')).toHaveAttribute(
    'href',
    at(gobi, `/mn/tours/${dunes.id}`),
  );
  await expect(head.locator('link[hreflang="x-default"]')).toHaveAttribute(
    'href',
    at(gobi, `/mn/tours/${dunes.id}`),
  );
  await expect(head.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /\/public\/images\//,
  );
  await expect(head.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_GB');
  await expect(head.locator('meta[name="robots"]')).toHaveCount(0);
});

test('keeps filtered lists out of search engines, and lists every tour in the sitemap', async ({
  page,
  request,
}) => {
  const { gobi, steppe } = seeded();

  await page.goto(at(gobi, '/en/tours?destination=Gobi'));
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex');

  const sitemap = await (await request.get(at(gobi, '/sitemap.xml'))).text();

  for (const tour of gobi.tours) expect(sitemap).toContain(at(gobi, `/mn/tours/${tour.id}`));

  for (const tour of steppe.tours) expect(sitemap).not.toContain(tour.id);
  expect(sitemap).toContain('hreflang="en"');

  const robots = await (await request.get(at(gobi, '/robots.txt'))).text();

  expect(robots).toContain(`Sitemap: ${at(gobi, '/sitemap.xml')}`);
});
