import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { act, openTab, pickDay } from './records.ts';
import { inDays, openDeparture } from './tours.ts';

const traveller = (firstName: string) => ({ firstName, lastName: 'Дорж' });

test('a member closes sales, changes the seats, marks a departure ready, starts and completes it', async ({
  page,
  tms,
}) => {
  const departure = await openDeparture(tms, 4);

  const confirmed = await tms.bookings.create({
    departureId: departure.id,
    passengers: [traveller('Болд')],
  });

  const pending = await tms.bookings.create({
    departureId: departure.id,
    passengers: [traveller('Сүрэн')],
  });

  await tms.bookings.confirm({ id: confirmed.id });
  await page.goto(`/tms/departures/${departure.id}`);
  await expect(page.getByText('Нээлттэй').first()).toBeVisible();
  await expectAccessible(page);

  await act(page, 'Борлуулалт хаах');
  await expect(page.getByText('Хаагдсан').first()).toBeVisible();

  await act(page, 'Суудал өөрчлөх');

  const seats = page.getByRole('spinbutton', { name: 'Суудал' });

  // Fewer seats than are taken is refused in the member's language, before it is sent.
  await seats.fill('1');
  await page.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(page.getByRole('alert')).toHaveText('Хамгийн багадаа 2');
  await seats.fill('6');
  await page.getByRole('button', { name: 'Хадгалах' }).click();
  await expect.poll(async () => (await tms.departures.get({ id: departure.id })).capacity).toBe(6);

  await openTab(page, 'Бэлэн байдал');
  await page.getByRole('button', { name: 'Бэлэн гэж тэмдэглэх' }).click();
  await expect(page.getByRole('button', { name: 'Бэлэн биш гэж тэмдэглэх' })).toBeVisible();

  await act(page, 'Эхлүүлэх');
  await expect(page.getByText('Хийгдэж буй').first()).toBeVisible();
  // Starting drops what was never confirmed and puts the rest on the road.
  expect((await tms.bookings.get({ id: pending.id })).status).toBe('cancelled');
  expect((await tms.bookings.get({ id: confirmed.id })).status).toBe('in_progress');

  await act(page, 'Дуусгах');
  await expect(page.getByText('Дууссан').first()).toBeVisible();
  await expect
    .poll(async () => (await tms.bookings.get({ id: confirmed.id })).status)
    .toBe('completed');
});

test('moving a departure a week later moves its guide with it', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);
  const guide = await tms.resources.create({ type: 'guide', name: `Ганаа ${unique()}` });
  const before = await tms.assignments.assign({ departureId: departure.id, resourceId: guide.id });
  const later = inDays(37);

  await page.goto(`/tms/departures/${departure.id}`);
  await act(page, 'Хуваарь өөрчлөх');
  // The date fields' clear buttons are named in Mongolian.
  await expect(page.getByRole('button', { name: 'Цэвэрлэх' })).toHaveCount(2);
  await pickDay(page, 'Эхлэх', later);
  // The end empties, so the departure keeps its two days.
  await expect(
    page.getByText('Хоосон бол хуваарийн үргэлжлэх хугацаа хэвээр үлдэнэ.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Хадгалах' }).click();

  await expect
    .poll(async () => (await tms.departures.get({ id: departure.id })).startDate)
    .toBe(later);
  expect((await tms.departures.get({ id: departure.id })).endDate).toBe(inDays(38));

  const [after] = await tms.assignments.list({ departureId: departure.id });
  const week = 7 * 24 * 60 * 60 * 1000;

  expect(new Date(after?.startsAt ?? 0).getTime() - new Date(before.startsAt).getTime()).toBe(week);
});

test('a signed-off departure shows the current vehicle capacity blocker', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [traveller('Болд'), traveller('Сүрэн'), traveller('Номин')],
  });

  const first = await tms.resources.create({
    type: 'vehicle',
    name: `Van ${unique()}`,
    capacity: 2,
  });

  const second = await tms.resources.create({
    type: 'vehicle',
    name: `Van ${unique()}`,
    capacity: 2,
  });

  const input = { departureId: departure.id };

  await tms.bookings.confirm({ id: booking.id });
  await tms.operations.markReady({ id: departure.id });

  const firstWindow = await tms.assignments.candidates({
    ...input,
    startsLocal: `${departure.startDate}T08:00`,
    endsLocal: `${departure.startDate}T10:00`,
  });

  const secondWindow = await tms.assignments.candidates({
    ...input,
    startsLocal: `${departure.startDate}T10:00`,
    endsLocal: `${departure.startDate}T12:00`,
  });

  await tms.assignments.assign({
    ...input,
    resourceId: first.id,
    startsAt: firstWindow.startsAt,
    endsAt: firstWindow.endsAt,
  });
  await tms.assignments.assign({
    ...input,
    resourceId: second.id,
    startsAt: secondWindow.startsAt,
    endsAt: secondWindow.endsAt,
  });
  await page.goto(`/tms/departures/${departure.id}?tab=readiness`);
  await expect(
    page.getByText('Томилгооны зарим үед 2 суудал л байна. 3 суудал шаардлагатай.'),
  ).toBeVisible();
  await expect(
    page.getByText(
      'Энэ хуваарийг өмнө нь бэлэн гэж тэмдэглэсэн байна. Аяллыг эхлүүлэхээс өмнө саадыг арилгана уу.',
    ),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Томилгооны зарим үед 2 суудал л байна. 3 суудал шаардлагатай.'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('cancelling a departure with a reason cancels its bookings', async ({ page, tms }) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [traveller('Номин')],
  });

  await tms.bookings.confirm({ id: booking.id });
  await page.goto(`/tms/departures/${departure.id}`);
  await act(page, 'Хуваарь цуцлах');

  const submit = page.getByRole('button', { name: 'Хуваарь болон захиалгуудыг нь цуцлах' });

  await expectAccessible(page);
  // A reason is required, and the member is told so in Mongolian.
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Энэ талбарыг бөглөнө үү');
  expect((await tms.departures.get({ id: departure.id })).status).toBe('open');

  await page.getByRole('textbox', { name: 'Шалтгаан' }).fill('Зам хаагдсан');
  await submit.click();

  await expect(page.getByText('Цуцлагдсан').first()).toBeVisible();
  await expect(page.getByText('Зам хаагдсан').first()).toBeVisible();
  expect(await tms.departures.get({ id: departure.id })).toMatchObject({
    status: 'cancelled',
    cancelReason: 'Зам хаагдсан',
  });
  expect((await tms.bookings.get({ id: booking.id })).status).toBe('cancelled');
});

test('a member creates a departure for a tour from the departures page, then deletes the draft', async ({
  page,
  tms,
}) => {
  const { tourId } = await openDeparture(tms, 2);
  const tour = await tms.tours.get({ id: tourId });

  await page.goto('/tms/departures');
  await page.getByRole('button', { name: 'Шинэ хуваарь' }).first().click();
  // What the member types first stays once the tour they then pick loads.
  await pickDay(page, 'Эхлэх', inDays(60));
  await page.getByRole('button', { name: /^Аялал/ }).click();
  await page.getByPlaceholder('Хайх').fill(tour.code);
  await page.getByRole('option', { name: new RegExp(tour.name) }).click();
  await page.getByRole('spinbutton', { name: 'Суудал' }).fill('12');
  await page.getByRole('button', { name: 'Хуваарь үүсгэх' }).click();

  await expect.poll(async () => (await tms.departures.list({ tourId })).items.length).toBe(2);

  const created = (await tms.departures.list({ tourId })).items.find(
    (item) => item.startDate === inDays(60),
  );

  expect(created).toMatchObject({ status: 'draft', capacity: 12 });
  await expect(page.getByText(created?.code ?? 'missing').first()).toBeVisible();

  await act(page, 'Хуваарь устгах');
  await page.getByRole('button', { name: 'Устгах' }).click();
  await expect.poll(async () => (await tms.departures.list({ tourId })).items.length).toBe(1);
});

test('the departure table keeps its header in place as the rows scroll', async ({ page, tms }) => {
  const code = `SCROLL${unique()}`.toUpperCase();
  const tour = await tms.tours.create({ code, name: code, currency: 'MNT', durationDays: 1 });

  for (const day of [30, 31, 32, 33, 34, 35, 36, 37, 38, 39]) {
    await tms.departures.create({ tourId: tour.id, startDate: inDays(day), capacity: 4 });
  }

  await page.setViewportSize({ width: 1100, height: 420 });
  await page.goto(`/tms/departures?searchValue=${code}`);
  const table = page.getByRole('table');
  const header = table.getByRole('columnheader').filter({ hasText: 'Хуваарь' });

  const firstRecord = table
    .getByRole('row')
    .filter({ hasText: `${code}-` })
    .first();

  await firstRecord.hover();
  const headerTop = await header.evaluate((cell) => cell.getBoundingClientRect().top);
  const rowTop = await firstRecord.evaluate((row) => row.getBoundingClientRect().top);

  await page.mouse.wheel(0, 240);
  await expect
    .poll(() => firstRecord.evaluate((row) => row.getBoundingClientRect().top))
    .toBeLessThan(rowTop - 64);
  expect(await header.evaluate((cell) => cell.getBoundingClientRect().top)).toBe(headerTop);
});

test('editing a departure preserves the times and notes in collapsed sections', async ({
  page,
  tms,
}, info) => {
  const departure = await openDeparture(tms, 6);
  const id = departure.id;
  const notes = 'Үүдэнд цуглана';
  await tms.departures.update({ id, departureTime: '07:30', returnTime: '17:00', notes });
  await page.goto(`/tms/departures/${id}`);
  await act(page, 'Хуваарь өөрчлөх');
  const minimum = page.getByRole('spinbutton', { name: 'Аялагчийн доод тоо' });
  await minimum.fill('2');
  const memo = page.getByRole('textbox', { name: 'Тэмдэглэл', exact: true });
  await expect(memo).toBeHidden();
  await page.getByRole('button', { name: 'Хадгалах', exact: true }).click();
  await expect
    .poll(() => tms.departures.get({ id }))
    .toMatchObject({ minParticipants: 2, departureTime: '07:30', returnTime: '17:00', notes });
  await page.reload();
  await act(page, 'Хуваарь өөрчлөх');
  await expect(minimum).toHaveValue('2');
  await page.getByRole('button', { name: /^Явах, буцах цаг/ }).click();
  await page.getByRole('button', { name: 'Тэмдэглэл Бичсэн', exact: true }).click();
  await expect(memo).toHaveValue(notes);
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('edit.png'), animations: 'disabled' });
});
