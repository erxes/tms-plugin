import { expect, it, vi } from 'vite-plus/test';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

it('counts starts in the selected month and pages that day in departure-time order', async () => {
  const client = clientAs(newOrg());
  const { tour } = await openDeparture(client);
  const date = '2040-02-29';

  const create = (startDate: string, departureTime?: string) =>
    client.departures.create({ tourId: tour.id, startDate, departureTime, capacity: 10 });

  await create('2040-02-28');
  const untimed = await create(date);
  const afternoon = await create(date, '13:00');
  const morning = await create(date, '09:00');
  await create('2040-03-01');

  const month = await client.departures.calendar({ date });
  expect(month.nextStartDate).toBe('2040-03-01');
  expect(month.days).toEqual([
    { startDate: '2040-02-28', count: 1 },
    { startDate: date, count: 3 },
  ]);
  expect((await clientAs(newOrg()).departures.calendar({ date })).days).toEqual([]);

  const page = await client.departures.list({ startDate: date, limit: 2 });
  expect(page.items.map((row) => row.id)).toEqual([morning.id, afternoon.id]);
  expect(page.items[0]?.tourName).toBe(tour.name);
  expect(page.nextCursor).toBeTruthy();

  const next = await client.departures.list({
    startDate: date,
    cursor: page.nextCursor ?? undefined,
  });

  expect(next.items.map((row) => row.id)).toEqual([untimed.id]);
});

it('uses the operator’s day by default and distinguishes remaining seats from a past cutoff', async () => {
  const client = clientAs(newOrg());
  const { tour } = await openDeparture(client);
  const timezone = 'Pacific/Kiritimati';
  await client.settings.update({ timezone });
  const today = Temporal.Now.zonedDateTimeISO(timezone).toPlainDate().toString();

  const closed = await client.departures.create({
    tourId: tour.id,
    capacity: 5,
    startDate: today,
    bookingCutoff: new Date(0),
  });

  const calendar = await client.departures.calendar({});
  expect(calendar.today).toBe(today);
  expect(calendar.days).toContainEqual({ startDate: today, count: 1 });
  const daily = await client.departures.list({ startDate: today });
  expect(daily.items.find((row) => row.id === closed.id)).toMatchObject({
    cutoffPassed: true,
    availableSeats: 5,
  });
});

it('keeps week starts, month marks and the next start in the same filtered view', async () => {
  const client = clientAs(newOrg());
  const { tour } = await openDeparture(client);

  const create = (startDate: string) =>
    client.departures.create({ tourId: tour.id, startDate, capacity: 10 });

  await create('2040-12-30');
  const first = await create('2040-12-31');
  const last = await create('2041-01-06');
  await create('2041-01-07');
  const range = { startsFrom: first.startDate, to: last.startDate };
  const page = await client.departures.list(range);
  expect(page.items.map((row) => row.id)).toEqual([first.id, last.id]);
  const view = { date: first.startDate, search: first.code };
  await expect(client.departures.calendar(view)).resolves.toMatchObject({
    days: [{ startDate: first.startDate, count: 1 }],
    nextStartDate: null,
  });
  await expect(client.departures.calendar({ ...view, search: last.code })).resolves.toMatchObject({
    days: [],
    nextStartDate: last.startDate,
  });
  await expect(clientAs(newOrg()).departures.calendar(view)).resolves.toMatchObject({
    days: [],
    nextStartDate: null,
  });
  await expect(clientAs(newOrg(), []).departures.calendar(view)).rejects.toMatchObject({
    status: 403,
  });
});

it('reports the same local instant for the calendar day and time when viewing another month', async () => {
  const client = clientAs(newOrg());
  await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });
  vi.useFakeTimers({ toFake: ['Date'] });

  try {
    vi.setSystemTime(new Date('2026-12-31T16:05:32Z'));
    await expect(client.departures.calendar({ date: '2026-12-01' })).resolves.toMatchObject({
      today: '2027-01-01',
      localTime: '00:05',
    });
  } finally {
    vi.useRealTimers();
  }
});
