import type { Page } from '@playwright/test';
import { expect, expectAccessible, seeSettings, test, unique } from './fixtures.ts';
import { act, openTab, pickDay } from './records.ts';

/** Starts a quotation option once the organisation's currency has filled in with its settings. */
const startOption = async (page: Page, name: string) => {
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await expect(page.getByRole('button', { name: /^Валют/ })).toContainText('MNT');
  await page.getByRole('button', { name: 'Хувилбар эхлүүлэх' }).click();
};

const dayFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('a member takes an enquiry, quotes it, issues and accepts the quote, and books it', async ({
  page,
  pluginURL,
  tms,
}) => {
  const name = `Сараа ${unique()}`;
  const start = dayFromNow(45);

  // The enquiry, as the office types it.
  await seeSettings(page, pluginURL, { defaultCurrency: 'MNT' });
  await page.goto('/tms/enquiries');
  await page.getByRole('button', { name: 'Шинэ хүсэлт' }).first().click();
  await page.getByRole('textbox', { name: 'Нэр' }).fill(name);
  await page.getByRole('textbox', { name: 'Утас' }).fill(`+9768${String(Date.now()).slice(-7)}`);
  await page.getByRole('textbox', { name: 'Очих газрууд' }).fill('Говь');
  await pickDay(page, 'Эхлэх', start);
  await page.getByRole('spinbutton', { name: 'Насанд хүрэгчид' }).fill('2');
  await page.getByRole('button', { name: 'Хүсэлт үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.enquiries.list({ search: name })).items)
    .toMatchObject([{ status: 'new', adults: 2, destinations: ['Говь'], travelFrom: start }]);

  const [enquiry] = (await tms.enquiries.list({ search: name })).items;

  if (!enquiry) throw new Error('The enquiry was not created');

  // A first option: its terms and one day of programme.
  await page.goto(`/tms/enquiries/${enquiry.id}`);
  await openTab(page, 'Үнийн санал');
  await page.getByRole('button', { name: 'Шинэ хувилбар' }).click();
  await startOption(page, 'Говийн аялал');
  await pickDay(page, 'Хүчинтэй хугацаа', dayFromNow(20));
  await page.getByRole('textbox', { name: 'Нэмэгдэл' }).fill('20');
  await page.getByRole('textbox', { name: 'Гарчиг' }).first().fill('Даланзадгад');
  await page.getByRole('button', { name: 'Үнийн санал хадгалах' }).click();

  await expect
    .poll(async () => (await tms.quotations.list({ enquiryId: enquiry.id }))[0])
    .toMatchObject({ status: 'draft', markupPercent: '20.00', label: 'Говийн аялал' });

  // A cost: two jeep days at ₮500,000.00.
  await page.getByRole('button', { name: 'Мөр нэмэх' }).click();
  await page.getByRole('combobox', { name: 'Төрөл' }).click();
  await page.getByRole('option', { name: 'Нэмэлт' }).click();
  // The programme's days have descriptions too: the line's field is the last one.
  await page.getByRole('textbox', { name: 'Тайлбар' }).last().fill('Жийп');
  await page.getByRole('textbox', { name: 'Тоо хэмжээ' }).fill('2');
  await page.getByRole('spinbutton', { name: 'Нэгжийн өртөг' }).fill('500000');
  await page.getByRole('button', { name: 'Мөр нэмэх' }).click();

  await expect
    .poll(async () => (await tms.quotations.list({ enquiryId: enquiry.id }))[0])
    .toMatchObject({ costTotal: 100_000_000, sellingTotal: 120_000_000, marginPercent: '16.67' });
  await expectAccessible(page);

  // Sent, accepted, booked.
  await page.getByRole('button', { name: 'Илгээх' }).click();
  await expect
    .poll(async () => (await tms.enquiries.get({ id: enquiry.id })).status)
    .toBe('quoted');
  await page.getByRole('button', { name: 'Зөвшөөрөх' }).click();
  await expect
    .poll(async () => (await tms.quotations.list({ enquiryId: enquiry.id }))[0]?.status)
    .toBe('accepted');
  await page.getByRole('button', { name: 'Захиалга болгох' }).click();
  // Whether the customer travels is asked: they take the first row; the second is a name only.
  const travels = page.getByRole('combobox', { name: 'Захиалгын харилцагч өөрөө аялах уу?' });

  await expect(travels).toContainText('Үгүй');
  await travels.click();
  await page.getByRole('option', { name: /^Тийм, 1-р аялагчаар/ }).click();
  await page.getByRole('textbox', { name: 'Нэр' }).last().fill('Бат');
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  await expect
    .poll(async () => (await tms.quotations.list({ enquiryId: enquiry.id }))[0]?.bookingId)
    .toEqual(expect.any(String));

  const [quotation] = await tms.quotations.list({ enquiryId: enquiry.id });
  const booking = await tms.bookings.get({ id: quotation?.bookingId ?? '' });

  expect(booking).toMatchObject({
    totalAmount: 120_000_000,
    currency: 'MNT',
    quotationId: quotation?.id,
    status: 'pending',
  });
  expect(booking.passengers.map((row) => [row.firstName, row.travellerOnly])).toEqual([
    [name.split(' ')[0], false],
    ['Бат', true],
  ]);
  expect(booking.passengers[0]?.customerId).toBe(enquiry.customerId);
  expect(booking.passengers[1]?.customerId).toBeNull();
  await expect
    .poll(async () => (await tms.enquiries.get({ id: enquiry.id })).status)
    .toBe('booked');
});

test('a draft changes currency and waits for its rates; accepting one option leaves the other not selected', async ({
  page,
  tms,
}) => {
  const enquiry = await tms.enquiries.create({
    contactName: `Номин ${unique()}`,
    contactEmail: `nomin-${unique()}@example.mn`,
    market: 'inbound',
    destinations: ['Хөвсгөл'],
    adults: 2,
  });

  const priced = async (label: string) => {
    const draft = await tms.quotations.create({ enquiryId: enquiry.id, label, currency: 'MNT' });

    await tms.quotations.update({
      id: draft.id,
      validUntil: dayFromNow(20),
      days: [{ dayNumber: 1, title: 'Хатгал' }],
    });

    return tms.quotations.saveLines({
      id: draft.id,
      lines: [
        {
          kind: 'additional',
          description: 'Завь',
          quantity: '1',
          unitCost: 345_000_00,
          currency: 'MNT',
        },
      ],
    });
  };

  const first = await priced('Нэг');
  const second = await priced('Хоёр');

  // The first option sells in dollars: its tögrög line keeps its amount and waits for a rate.
  await page.goto(`/tms/enquiries/${enquiry.id}`);
  await openTab(page, 'Үнийн санал');
  await page.getByRole('button', { name: '#1 · v1 · Нэг' }).click();
  await page.getByRole('button', { name: /^Валют/ }).click();
  await page.getByPlaceholder('Хайх').fill('USD');
  await page.getByRole('option', { name: 'USD', exact: true }).click();
  await page.getByRole('button', { name: 'Үнийн санал хадгалах' }).click();
  await expect(page.getByText('1 мөрөнд USD руу хөрвүүлэх ханш хэрэгтэй')).toBeVisible();
  await expect
    .poll(async () => tms.quotations.get({ id: first.id }))
    .toMatchObject({ currency: 'USD', missingRates: 1, costTotal: 0 });

  await page.getByRole('button', { name: 'Ханш оруулах' }).click();
  await page.getByRole('textbox', { name: /Завь/ }).fill('0.00029');
  await page.getByRole('button', { name: 'Ханш хадгалах' }).click();
  await expect
    .poll(async () => tms.quotations.get({ id: first.id }))
    .toMatchObject({
      missingRates: 0,
      costTotal: 100_05,
      lines: [{ currency: 'MNT', unitCost: 345_000_00, exchangeRate: '0.00029000' }],
    });

  // Both sent; the customer takes the first.
  await tms.quotations.issue({ id: first.id });
  await tms.quotations.issue({ id: second.id });
  await page.reload();
  await page.getByRole('button', { name: '#1 · v1 · Нэг' }).click();
  await page.getByRole('button', { name: 'Зөвшөөрөх' }).click();
  await expect
    .poll(async () => (await tms.quotations.get({ id: second.id })).status)
    .toBe('not_selected');
  await expect(page.getByText('Сонгогдоогүй')).toBeVisible();
  await expectAccessible(page);
});

test('an enquiry is marked lost with a reason, and reopened', async ({ page, tms }) => {
  const enquiry = await tms.enquiries.create({
    contactName: `Туяа ${unique()}`,
    contactEmail: `tuya-${unique()}@example.mn`,
    market: 'domestic',
    destinations: ['Хөвсгөл'],
  });

  await page.goto(`/tms/enquiries/${enquiry.id}`);
  await act(page, 'Алдсанаар тэмдэглэх');
  await page.getByRole('button', { name: 'Үнэ өндөр' }).click();
  await page.getByRole('button', { name: 'Алдсанаар тэмдэглэх' }).click();
  await expect
    .poll(async () => tms.enquiries.get({ id: enquiry.id }))
    .toMatchObject({ status: 'lost', lostReason: 'Үнэ өндөр' });

  await act(page, 'Дахин нээх');
  await expect
    .poll(async () => (await tms.enquiries.get({ id: enquiry.id })).status)
    .toBe('in_progress');
  await expectAccessible(page);
});
