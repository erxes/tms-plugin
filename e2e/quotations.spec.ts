import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('the quotations page lists every enquiry’s quotations and opens one in the side panel', async ({
  page,
  tms,
}, result) => {
  const name = `Номин ${unique()}`;

  const enquiry = await tms.enquiries.create({
    contactName: name,
    contactEmail: `nomin-${unique()}@example.mn`,
    market: 'inbound',
    destinations: ['Тэрэлж'],
  });

  const quotation = await tms.quotations.create({
    enquiryId: enquiry.id,
    label: 'Тэрэлж 2 өдөр',
    currency: 'MNT',
  });

  await page.goto('/tms/quotations');

  const row = page.getByRole('row').filter({ hasText: name });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('#1 · v1 · Тэрэлж 2 өдөр');
  await expect(row).toContainText('Ноорог');
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('quotations.png') });

  await row.getByText('#1 · v1 · Тэрэлж 2 өдөр', { exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last()).toBeVisible();
  await expect(page.getByText(`E-${enquiry.number}`).first()).toBeVisible();
  expect(quotation.enquiryId).toBe(enquiry.id);
});

test('a member starts a quotation from the quotations page for an enquiry they pick', async ({
  page,
  tms,
}, result) => {
  const name = `Ариун ${unique()}`;

  const enquiry = await tms.enquiries.create({
    contactName: name,
    contactEmail: `ariun-${unique()}@example.mn`,
    market: 'inbound',
    destinations: ['Хөвсгөл'],
  });

  await page.goto('/tms/quotations');
  await page.getByRole('button', { name: 'Шинэ үнийн санал' }).first().click();
  await page.getByRole('button', { name: /^Хүсэлт/ }).click();
  await page.getByPlaceholder('Хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill('Хөвсгөл 5 өдөр');
  await page.getByRole('button', { name: /^Валют/ }).click();
  // The enquiry picker's list may still be closing: type into the currency's, the newest.
  await page.getByPlaceholder('Хайх').last().fill('MNT');
  await page.getByRole('option', { name: 'MNT', exact: true }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хувилбар эхлүүлэх' }).click();

  // The quotation opens in the side panel, under its enquiry.
  await expect(page.getByText('#1 · v1 · Хөвсгөл 5 өдөр').first()).toBeVisible();
  await expect(page.getByText(`E-${enquiry.number}`).first()).toBeVisible();
  await page.screenshot({ path: result.outputPath('quotation-panel.png') });
  await expect
    .poll(async () => (await tms.quotations.list({ enquiryId: enquiry.id })).length)
    .toBe(1);
});
