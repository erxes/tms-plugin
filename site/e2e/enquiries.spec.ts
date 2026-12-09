import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { at, seeded, tourOf } from './helpers.ts';
import { office } from './staff.ts';
import { officeBrowser } from './staffWeb.ts';
import { visitor } from './steps.ts';

test('a website enquiry reaches the staff quotation workflow', async ({
  page,
  context,
  browser,
}, info) => {
  await context.setExtraHTTPHeaders(visitor());
  const { gobi } = seeded();
  const tour = tourOf(gobi, 'altai');
  const mn = info.project.name === 'dark';
  const language = mn ? 'mn' : 'en';
  const name = `Synthetic FIT ${info.project.name} ${Date.now()}`;
  const email = `fit-${info.project.name}-${Date.now()}@example.test`;

  await page.goto(at(gobi, `/${language}/tours/${tour.id}`));
  await page
    .getByRole('link', { name: mn ? 'Энэ аяллын талаар лавлах' : 'Enquire about this tour' })
    .click();
  await expect(
    page.getByRole('heading', {
      name: mn ? 'Энэ аяллын талаар лавлах' : 'Enquire about this tour',
    }),
  ).toBeVisible();
  const requestId = await page.locator('input[name=requestId]').inputValue();

  const crossSite = await page.request.post(page.url(), {
    headers: { origin: 'https://wrong.example' },
    form: { requestId, name, email, travellers: '3' },
  });

  expect(crossSite.status()).toBe(400);
  const { violations } = await new AxeBuilder({ page }).analyze();

  expect(violations.filter(({ impact }) => impact === 'critical' || impact === 'serious')).toEqual(
    [],
  );
  await page.getByLabel(mn ? 'Таны нэр' : 'Your name').fill(name);
  await page.getByLabel(mn ? 'Аялагчдын тоо' : 'Number of travellers').fill('3');
  await page
    .getByLabel(mn ? 'Онцгой хэрэгцээ' : 'Special requirements')
    .fill('Synthetic itinerary enquiry');

  const submit = page.getByRole('button', { name: mn ? 'Лавлагаа илгээх' : 'Send enquiry' });

  await submit.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel(mn ? 'Имэйл' : 'Email').fill(email);
  await submit.click();
  await expect(
    page.getByRole('heading', {
      name: mn ? 'Компани таны лавлагааг хүлээн авлаа' : 'The company received your enquiry',
    }),
  ).toBeVisible();

  const staff = await office(gobi);
  const desk = await officeBrowser(browser);

  try {
    const panel = await desk.newPage();

    await panel.goto('/tms/enquiries');
    // Open the row from Enquiries, keeping the assertion independent of other parallel test data.
    await panel.getByText(name, { exact: false }).first().click();
    await expect(panel.getByText('Website enquiry', { exact: true })).toBeVisible();
    await expect(panel.getByText(email, { exact: true })).toBeVisible();
    await panel.getByRole('tab', { name: 'Quotations' }).click();
    await panel.getByRole('button', { name: 'New option' }).click();
    await panel.getByLabel('Label').fill('Synthetic itinerary option');
    await panel.getByRole('button', { name: 'Currency Pick one' }).click();
    await panel.getByRole('option', { name: 'MNT', exact: true }).click();
    await panel.getByRole('button', { name: 'Start option' }).click();
    await expect(
      panel.getByRole('heading', { name: /Synthetic itinerary option.*Draft/ }),
    ).toBeVisible();

    const {
      items: [enquiry],
    } = await staff.tms.enquiries.list({ search: name });

    expect(enquiry).toMatchObject({
      tourId: tour.id,
      channelId: gobi.channelId,
      status: 'in_progress',
    });
  } finally {
    await desk.close();
  }
});
