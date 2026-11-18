import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab, tabsOf } from './records.ts';
import { openDeparture } from './tours.ts';

test("a customer's panel shows their travel details and lists their bookings", async ({
  page,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);
  const name = `Ариунаа ${unique()}`;

  const booking = await tms.bookings.create({
    departureId: departure.id,
    contactName: name,
    contactEmail: `ariunaa.${unique()}@example.mn`,
    passengers: [{ firstName: 'Ариунаа' }],
  });

  await page.goto(`/tms/bookings/${booking.id}`);
  await page
    .getByRole('button', { name: new RegExp(name) })
    .first()
    .click();

  // Core's customer panel, with what Tours adds to it, and no supplier tab: that is for companies.
  await expect(page.getByText('Аяллын мэдээлэл').first()).toBeVisible();
  expect((await tabsOf(page)).filter((tab) => tab.includes('Нийлүүлэгч'))).toEqual([]);
  await openTab(page, 'Захиалга');
  await expect(page.getByRole('cell', { name: booking.number })).toBeVisible();
  await expectAccessible(page);
});

test("a company's panel shows the supplier it is in Tours", async ({ page, tms }) => {
  const name = `Говь тур ${unique()}`;
  const supplier = await tms.suppliers.create({ name, type: 'Тээвэр' });

  await page.goto(`/tms/suppliers/${supplier.id}`);
  await page
    .getByRole('button', { name: new RegExp(name) })
    .first()
    .click();

  // Core's company panel opens over the supplier, with no bookings tab: bookings are customers'.
  await expect(page.getByRole('heading', { name: 'Хүмүүс' })).toBeVisible();
  expect((await tabsOf(page)).filter((tab) => tab.includes('Захиалга'))).toEqual([]);
  await openTab(page, 'Нийлүүлэгч');
  await expect(page.getByText('Тээвэр').first()).toBeVisible();
  await expectAccessible(page);
});
