import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a traveller waits on a full departure without a seat, then books the seat a cancellation frees', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 1);

  const first = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Болд' }],
  });

  await tms.bookings.confirm({ id: first.id });

  await page.goto(`/tms/departures/${departure.id}`);
  await openTab(page, 'Хүлээлгийн жагсаалт');
  await expect(page.getByText('Хүлээж буй хүн алга')).toBeVisible();
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Аялагч' }).fill('Номин Дорж');
  await page.getByRole('textbox', { name: 'Имэйл' }).fill(`nomin.${unique()}@example.mn`);
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).last().click();

  // The new entry opens in the side panel, as every record does.
  const entry = page.getByRole('tabpanel').last();

  await expect(entry).toContainText('Хүлээж буй');
  await expect(entry).toContainText(departure.code);
  await expectAccessible(page);

  // Waiting takes no seat: the departure stays full, with nothing held.
  const full = await tms.departures.get({ id: departure.id });

  expect({
    free: full.availableSeats,
    held: full.heldSeats,
    confirmed: full.confirmedSeats,
  }).toEqual({
    free: 0,
    held: 0,
    confirmed: 1,
  });

  // A cancellation frees the seat and offers it to the first in line, held for them.
  await tms.bookings.cancel({ id: first.id, reason: 'Өвчтэй' });
  await page.reload();
  await expect(entry).toContainText('Санал болгосон');
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).heldSeats).toBe(1);

  await entry.getByRole('button', { name: 'Захиалга болгох' }).click();
  await expect(page.getByText('Захиалга болгох').first()).toBeVisible();
  await page.getByRole('button', { name: 'Захиалга үүсгэх' }).click();

  await expect
    .poll(async () => {
      const after = await tms.departures.get({ id: departure.id });

      return { free: after.availableSeats, held: after.heldSeats };
    })
    .toEqual({ free: 0, held: 1 });
  await expect(page.getByText('Номин Дорж').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a member adds a traveller who waits on a website’s channel', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 1);
  const channel = await tms.channels.create({ name: `Вэб ${unique()}`, kind: 'website' });
  const name = `Сувд ${unique()}`;

  await tms.listings.save({ channelId: channel.id, tourId: departure.tourId });
  await tms.bookings.create({ departureId: departure.id, passengers: [{ firstName: 'Болд' }] });

  await page.goto(`/tms/departures/${departure.id}`);
  await openTab(page, 'Хүлээлгийн жагсаалт');
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).click();
  await page.getByRole('textbox', { name: 'Аялагч' }).fill(name);
  await page.getByRole('textbox', { name: 'Имэйл' }).fill(`suvd.${unique()}@example.mn`);
  await page.getByLabel('Суваг', { exact: true }).click();
  // A plain list, or a searched one once the organisation has many channels.
  await page.getByRole('option', { name: new RegExp(channel.name) }).click();
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).last().click();

  await expect
    .poll(async () => tms.waitlist.list({ departureId: departure.id }))
    .toMatchObject([{ channelId: channel.id }]);
});

test('the waitlist page lists who waits on every departure and opens one in the side panel', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 1);
  const name = `Сараа ${unique()}`;

  await tms.bookings.create({ departureId: departure.id, passengers: [{ firstName: 'Болд' }] });
  await tms.waitlist.add({
    departureId: departure.id,
    contactName: name,
    contactEmail: `saraa.${unique()}@example.mn`,
    seats: 2,
  });

  await page.goto('/tms/waitlist');

  const row = page.getByRole('row').filter({ hasText: name });

  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Хүлээж буй');
  await expectAccessible(page);
  await page.screenshot({ path: result.outputPath('waitlist.png') });

  await row.getByText(name).click();
  await expect(page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last()).toBeVisible();
  await expect(page.getByRole('tabpanel').last()).toContainText(departure.code);
});

test('a member puts a traveller in line from the waitlist page, picking the full departure', async ({
  page,
  tms,
}, result) => {
  const departure = await openDeparture(tms, 1);
  const name = `Тэмүүлэн ${unique()}`;

  await tms.bookings.create({ departureId: departure.id, passengers: [{ firstName: 'Болд' }] });

  await page.goto('/tms/waitlist');
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).first().click();
  await page.getByRole('button', { name: /^Хуваарь/ }).click();
  await page.getByPlaceholder('Хайх').fill(departure.code);
  await page.getByRole('option', { name: new RegExp(departure.code) }).click();
  await page.getByRole('textbox', { name: 'Аялагч' }).fill(name);
  await page.getByRole('textbox', { name: 'Имэйл' }).fill(`temuulen.${unique()}@example.mn`);
  await page.getByRole('spinbutton', { name: 'Суудал' }).fill('2');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Хүлээлгийн жагсаалтад нэмэх' }).last().click();

  const panel = page.getByRole('tabpanel').last();

  await expect(panel).toContainText(name);
  await expect(panel).toContainText('Хүлээж буй');
  await page.screenshot({ path: result.outputPath('waitlist-panel.png') });
  await expect
    .poll(async () => (await tms.waitlist.list({ departureId: departure.id })).length)
    .toBe(1);
});
