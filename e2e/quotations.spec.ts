import { expect, expectAccessible, test, unique } from './fixtures.ts';

test('the quotations page lists every enquiry’s quotations and opens the enquiry of one', async ({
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
  await page.getByRole('searchbox', { name: 'Хайх' }).fill(name);

  const row = page.getByRole('row').filter({ hasText: name });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('#1 · v1 · Тэрэлж 2 өдөр');
  await expect(row).toContainText('Ноорог');
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('quotations.png') });

  // A status the quotation lacks hides it; the choice stays in the address.
  await page.getByRole('combobox', { name: 'Төлөв' }).selectOption('issued');
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Төлөв' })).toHaveValue('issued');
  await page.getByRole('combobox', { name: 'Төлөв' }).selectOption('draft');

  await row.getByText('#1 · v1 · Тэрэлж 2 өдөр', { exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last()).toBeVisible();
  await expect(page.getByText(`E-${enquiry.number}`).first()).toBeVisible();
  expect(quotation.enquiryId).toBe(enquiry.id);
});
