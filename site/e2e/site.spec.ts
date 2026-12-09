import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { at, noSideScroll, seeded, tourOf, watch } from './helpers.ts';
import { LOG, SITE_PORT } from './stack.ts';

test('each company’s host shows its own name, colours, contact and tours, and none of the other’s', async ({
  page,
}) => {
  const { gobi, steppe } = seeded();
  const problems = watch(page);

  await page.goto(at(gobi, '/mn'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'mn');
  await expect(page.getByRole('heading', { level: 1, name: 'Говь руу хамтдаа' })).toBeVisible();

  for (const tour of gobi.tours)
    await expect(page.getByRole('link', { name: tour.mn }).first()).toBeVisible();

  for (const tour of steppe.tours) await expect(page.getByText(tour.mn)).toHaveCount(0);
  await expect(page.getByRole('link', { name: '+976 7000 0000' }).first()).toBeVisible();
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    ),
  ).toBe('#9a3412');

  await page.goto(at(steppe, '/en'));

  for (const tour of steppe.tours)
    await expect(page.getByRole('link', { name: tour.en }).first()).toBeVisible();

  for (const tour of gobi.tours) await expect(page.getByText(tour.en)).toHaveCount(0);
  // Steppe gave no phone, address or social page: the site invents none.
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(page.getByText('Facebook')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Find your next journey' })).toBeVisible();

  const colours = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
  );

  expect(colours).toBe('#1e3a8a');
  expect(problems).toEqual([]);
});

test('switches between Mongolian and English, keeping the page and its filters', async ({
  page,
}) => {
  const { gobi } = seeded();
  const problems = watch(page);
  const dunes = tourOf(gobi, 'dunes');

  await page.goto(at(gobi, '/mn/tours?market=inbound'));
  await expect(page.getByRole('heading', { level: 1, name: 'Аялал' })).toBeVisible();
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(at(gobi, '/en/tours?market=inbound'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('link', { name: dunes.en })).toBeVisible();

  await page.getByRole('link', { name: dunes.en }).click();
  await expect(page.getByRole('heading', { level: 1, name: dunes.en })).toBeVisible();
  await page.getByRole('link', { name: 'Монгол' }).click();
  await expect(page.getByRole('heading', { level: 1, name: dunes.mn })).toBeVisible();
  await expect(page).toHaveTitle(`${dunes.mn} · Gobi Tours`);
  expect(problems).toEqual([]);
});

test('keeps the visitor’s theme across pages, from a cookie', async ({ page }) => {
  const { gobi } = seeded();

  await page.goto(at(gobi, '/en'));
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto(at(gobi, '/en/tours'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'System' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});

test('renders on the server: the catalogue and a tour read the same with JavaScript off', async ({
  browser,
}) => {
  const { steppe } = seeded();
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const trek = tourOf(steppe, 'trek');

  await page.goto(at(steppe, '/en/tours'));

  for (const tour of steppe.tours) await expect(page.getByText(tour.en)).toBeVisible();
  await page.goto(at(steppe, `/en/tours/${trek.id}`));
  await expect(page.getByRole('heading', { name: 'Day by day' })).toBeVisible();
  await expect(page.getByText('$1,299').first()).toBeVisible();
  await context.close();
});

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`fits ${width} px without side scrolling, and passes axe on every page`, async ({
    page,
  }) => {
    const { gobi, steppe } = seeded();
    const problems = watch(page);

    await page.setViewportSize({ width, height: 900 });

    for (const [company, path] of [
      [gobi, '/mn'],
      [gobi, '/en/tours'],
      [gobi, `/mn/tours/${tourOf(gobi, 'dunes').id}`],
      [gobi, `/en/tours/${tourOf(gobi, 'altai').id}`],
      [gobi, '/mn/destinations'],
      [gobi, '/mn/contact'],
      [steppe, '/en'],
      [steppe, `/en/tours/${tourOf(steppe, 'city').id}`],
      [steppe, '/en/account'],
      [steppe, '/mn/no-such-page'],
    ] as const) {
      await page.goto(at(company, path));
      await noSideScroll(page);

      const { violations } = await new AxeBuilder({ page }).analyze();

      expect(
        violations.filter((found) => found.impact === 'serious' || found.impact === 'critical'),
        `${company.host}${path}`,
      ).toEqual([]);
    }

    // The missing page answers 404 on purpose; the browser logs that answer as well.
    expect(
      problems.filter(
        (problem) => !problem.startsWith('404 ') && !problem.includes('status of 404'),
      ),
    ).toEqual([]);
  });
}

test('answers 421 to a host no site names, and to a forged X-Forwarded-Host', async ({
  request,
}) => {
  const { gobi } = seeded();
  const address = `http://127.0.0.1:${SITE_PORT}/mn`;
  const host = 'unknown.example.test';
  const direct = await request.get(address, { headers: { host } });

  const forged = await request.get(address, {
    headers: { host, 'x-forwarded-host': gobi.host },
  });

  expect([direct.status(), await direct.text()]).toEqual([421, 'Unknown site']);
  expect(forged.status()).toBe(421);
});

test('never sends a secret key to the browser, in pages, styles or scripts', async ({
  page,
  request,
}) => {
  const { companies, gobi } = seeded();
  const sent: string[] = [];

  page.on('response', async (response) => {
    sent.push(JSON.stringify(response.headers()), await response.text().catch(() => ''));
  });

  for (const company of companies) {
    await page.goto(at(company, '/mn'));
    await page.goto(at(company, '/en/tours'));
    await page.goto(at(company, `/en/tours/${company.tours[0]?.id ?? ''}`));
    await page.waitForLoadState('networkidle');
  }

  sent.push(await (await request.get(at(gobi, '/brand.css'))).text());
  sent.push(await (await request.get(at(gobi, '/sitemap.xml'))).text());

  for (const company of companies) expect(sent.join('\n')).not.toContain(company.secretKey);
});

test.afterAll('the server’s log holds no secret key', () => {
  const log = readFileSync(LOG, 'utf8');

  for (const company of seeded().companies) expect(log).not.toContain(company.secretKey);
});
