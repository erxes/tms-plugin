import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/days.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

it('finds active vehicles by seats and guides by language, with no rates in the rows', async () => {
  const org = newOrg();
  const staff = clientAs(org);
  const viewer = clientAs(org, [PERMISSIONS.view]);
  const { departure } = await openDeparture(staff);

  const van = await staff.resources.create({
    type: 'vehicle',
    name: 'Van',
    capacity: 12,
    currency: 'MNT',
    costRate: 850_000,
  });

  const guide = await staff.resources.create({
    type: 'guide',
    name: 'Saraa',
    languages: ['Japanese', 'English'],
  });

  await staff.resources.create({ type: 'vehicle', name: 'Car', capacity: 4 });
  await staff.resources.create({
    type: 'vehicle',
    name: 'Blocked bus',
    capacity: 30,
    status: 'blocked',
  });
  await staff.resources.create({ type: 'guide', name: 'Nomin', languages: ['Mongolian'] });
  await staff.resources.create({ type: 'driver', name: 'Bat', languages: ['English'] });

  const vehicles = await viewer.assignments.candidates({
    departureId: departure.id,
    minimumSeats: 8,
  });

  expect(vehicles.items).toEqual([
    {
      id: van.id,
      name: van.name,
      type: 'vehicle',
      capacity: 12,
      languages: [],
      conflictDepartureId: null,
      conflictDepartureCode: null,
      unavailabilityKind: null,
    },
  ]);

  const guides = await viewer.assignments.candidates({
    departureId: departure.id,
    language: 'english',
  });

  expect(guides.items.map((resource) => resource.id)).toEqual([guide.id]);
  await expect(
    viewer.assignments.assign({ departureId: departure.id, resourceId: van.id }),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(viewer.resources.get({ id: van.id })).resolves.toMatchObject({ costRate: null });
});

it('counts all confirmed travellers for scheduling, including infants without a seat', async () => {
  const org = newOrg();
  const staff = clientAs(org);
  const viewer = clientAs(org, [PERMISSIONS.view]);
  const { tour, departure } = await openDeparture(staff);

  await staff.settings.update({ timezone: 'Asia/Ulaanbaatar', infantsTakeSeats: false });
  await staff.prices.create({ tourId: tour.id, passengerType: 'infant', amount: 100_000 });

  const booking = await staff.bookings.create({
    departureId: departure.id,
    passengers: [
      { firstName: 'Bat' },
      { firstName: 'Anu', passengerType: 'infant', travellerOnly: true },
    ],
  });

  await staff.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Pending' }],
  });
  await staff.bookings.confirm({ id: booking.id });
  await expect(viewer.assignments.departureSummary({ departureId: departure.id })).resolves.toEqual(
    { timezone: 'Asia/Ulaanbaatar', confirmedPassengers: 2 },
  );
  await expect(viewer.departures.get({ id: departure.id })).resolves.toMatchObject({
    confirmedSeats: 1,
  });
  await expect(
    clientAs(newOrg(), [PERMISSIONS.view]).assignments.departureSummary({
      departureId: departure.id,
    }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('shows an overnight conflict in operator time and accepts an adjacent window', async () => {
  const staff = clientAs(newOrg());
  const { tour, departure } = await openDeparture(staff);

  const second = await staff.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 10,
  });

  const driver = await staff.resources.create({ type: 'driver', name: 'Bat' });
  const date = departure.startDate;
  const next = addDays(date, 1);

  await staff.settings.update({ timezone: 'Asia/Ulaanbaatar' });

  const overnight = await staff.assignments.candidates({
    departureId: departure.id,
    startsLocal: `${date}T20:00`,
    endsLocal: `${next}T03:00`,
  });

  expect(overnight.startsAt.toISOString()).toBe(`${date}T12:00:00.000Z`);
  expect(overnight.endsAt.toISOString()).toBe(`${date}T19:00:00.000Z`);
  await staff.assignments.assign({
    departureId: departure.id,
    resourceId: driver.id,
    startsAt: overnight.startsAt,
    endsAt: overnight.endsAt,
  });

  const overlap = await staff.assignments.candidates({
    departureId: second.id,
    startsLocal: `${next}T01:00`,
    endsLocal: `${next}T05:00`,
  });

  expect(overlap.items).toMatchObject([
    { id: driver.id, conflictDepartureId: departure.id, conflictDepartureCode: departure.code },
  ]);
  await expect(
    staff.assignments.assign({
      departureId: second.id,
      resourceId: driver.id,
      startsAt: overlap.startsAt,
      endsAt: overlap.endsAt,
    }),
  ).rejects.toMatchObject({ data: { code: 'RESOURCE_CONFLICT' } });

  const adjacent = await staff.assignments.candidates({
    departureId: second.id,
    startsLocal: `${next}T03:00`,
    endsLocal: `${next}T05:00`,
  });

  expect(adjacent.items).toMatchObject([{ id: driver.id, conflictDepartureId: null }]);
  await expect(
    staff.assignments.assign({
      departureId: second.id,
      resourceId: driver.id,
      startsAt: adjacent.startsAt,
      endsAt: adjacent.endsAt,
    }),
  ).resolves.toMatchObject({ departureId: second.id });
  await expect(staff.assignments.list({ departureId: departure.id })).resolves.toMatchObject([
    { startsLocal: `${date}T20:00`, endsLocal: `${next}T03:00` },
  ]);
});

it('rechecks a free resource at save when two staff try to take the same slot', async () => {
  const org = newOrg();
  const staff = clientAs(org);
  const dispatcher = clientAs(org, [PERMISSIONS.view, PERMISSIONS.resourceManage], 'dispatcher');
  const { tour, departure } = await openDeparture(staff);

  const second = await staff.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 10,
  });

  const guide = await staff.resources.create({ type: 'guide', name: 'Saraa' });

  await expect(
    dispatcher.assignments.candidates({ departureId: second.id }),
  ).resolves.toMatchObject({ items: [{ id: guide.id, conflictDepartureId: null }] });

  const saved = await Promise.allSettled([
    staff.assignments.assign({ departureId: departure.id, resourceId: guide.id }),
    dispatcher.assignments.assign({ departureId: second.id, resourceId: guide.id }),
  ]);

  expect(saved.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(saved.filter((result) => result.status === 'rejected')).toMatchObject([
    { reason: { data: { code: 'RESOURCE_CONFLICT' } } },
  ]);
  await expect(staff.assignments.list({ resourceId: guide.id })).resolves.toHaveLength(1);
});

it('pages the operator week, keeps it tenant scoped and moves or removes active assignments when departures change', async () => {
  const org = newOrg();
  const staff = clientAs(org);
  const viewer = clientAs(org, [PERMISSIONS.view]);
  const outsider = clientAs(newOrg(), [PERMISSIONS.view]);
  const { departure } = await openDeparture(staff);
  const driver = await staff.resources.create({ type: 'driver', name: 'Bat' });
  const radio = await staff.resources.create({ type: 'equipment', name: 'Radio' });

  const van = await staff.resources.create({
    type: 'vehicle',
    name: 'Van',
    costRate: 1000,
    currency: 'MNT',
  });

  await staff.settings.update({ timezone: 'Asia/Ulaanbaatar' });
  await staff.assignments.assign({ departureId: departure.id, resourceId: van.id });

  const date = departure.startDate;
  const pages = [await viewer.assignments.week({ date, limit: 1 })];

  while (pages.length < 3) {
    pages.push(
      await viewer.assignments.week({
        date,
        limit: 1,
        cursor: pages.at(-1)?.nextCursor ?? undefined,
      }),
    );
  }

  const rowOf = ({ id, name, type }: typeof van) => ({ id, name, type });

  expect(pages.map((page) => page.items)).toEqual([[rowOf(driver)], [rowOf(radio)], [rowOf(van)]]);
  expect(pages[0]?.days).toHaveLength(7);
  expect(pages[0]?.days.map((day) => day.date)).toContain(date);
  expect(pages[0]?.timezone).toBe('Asia/Ulaanbaatar');
  expect(pages[0]?.assignments).toEqual([]);
  expect(pages[2]?.assignments).toMatchObject([
    { departureId: departure.id, departureCode: departure.code },
  ]);
  expect(pages[2]?.nextCursor).toBeNull();
  await expect(outsider.assignments.week({ date })).resolves.toMatchObject({
    items: [],
    assignments: [],
  });
  await expect(
    outsider.assignments.candidates({ departureId: departure.id }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(clientAs(org, []).assignments.week({ date })).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });

  // The filter the resources list takes.
  const vehicles = JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.type', op: 'in', value: ['vehicle'] }],
  });

  expect((await viewer.assignments.week({ date, filter: vehicles })).items).toEqual([rowOf(van)]);

  const moved = addDays(date, 14);

  await staff.departures.update({ id: departure.id, startDate: moved });
  await expect(viewer.assignments.week({ date, filter: vehicles })).resolves.toMatchObject({
    assignments: [],
  });
  await expect(viewer.assignments.week({ date: moved, filter: vehicles })).resolves.toMatchObject({
    assignments: [{ departureId: departure.id, startsLocal: `${moved}T00:00` }],
  });
  await staff.departures.cancel({ id: departure.id, reason: 'Road closed' });
  await expect(viewer.assignments.week({ date: moved, filter: vehicles })).resolves.toMatchObject({
    assignments: [],
  });

  const history = await viewer.assignments.list({ departureId: departure.id });

  expect(history).toHaveLength(1);
  expect(history[0]?.freedAt).toBeInstanceOf(Date);
});
