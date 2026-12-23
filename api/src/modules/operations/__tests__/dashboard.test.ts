import { expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays, dayIn } from '#/lib/days.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';
import { changeFor, fixture } from '../../suppliers/__tests__/commitment-fixture.ts';

it('uses the same readiness outcomes and totals across filters and cursor pages', async () => {
  const client = clientAs(newOrg());
  const { departure: ready, tour } = await openDeparture(client, 5, 2);
  const { departure: atRisk } = await openDeparture(client, 5, 4);

  const blocked = await client.departures.create({
    tourId: tour.id,
    startDate: daysFromNow(15),
    capacity: 5,
  });

  const guide = await client.resources.create({ type: 'guide', name: 'Bayar' });
  await client.assignments.assign({ departureId: ready.id, resourceId: guide.id });
  const booking = await client.bookings.create({ departureId: ready.id, passengers: people(1) });
  await client.bookings.confirm({ id: booking.id });
  await client.departures.open({ id: blocked.id });
  await client.tasks.create({
    departureId: blocked.id,
    title: 'Required task',
    required: true,
    dueAt: new Date(Date.now() - 60_000),
  });

  const completed = await client.tasks.create({
    departureId: blocked.id,
    title: 'Completed task',
    dueAt: new Date(Date.now() - 60_000),
  });

  await client.tasks.update({ id: completed.id, status: 'completed' });
  await client.departures.close({ id: blocked.id });

  const filters = { from: daysFromNow(0), to: daysFromNow(29), limit: 1 };
  const first = await client.operations.dashboard(filters);
  expect(first.items).toMatchObject([{ id: ready.id, risk: 'ready', confirmedPassengers: 1 }]);
  expect(first.summary).toMatchObject({
    total: 3,
    ready: 1,
    atRisk: 1,
    blocked: 1,
    today: 0,
    nextSeven: 2,
    nextThirty: 3,
    overdueTasks: 1,
  });
  expect(first.riskCounts).toEqual({ ready: 1, at_risk: 1, blocked: 1 });
  const empty = await client.operations.dashboard({ ...filters, tourId: tour.id, risk: 'at_risk' });
  expect(empty.riskCounts).toEqual({ ready: 1, at_risk: 0, blocked: 1 });
  expect(empty.summary.total).toBe(0);
  expect(empty.items).toEqual([]);
  expect(first.nextCursor).toBe(ready.id);

  const second = await client.operations.dashboard({ ...filters, cursor: ready.id });
  expect(second.items).toMatchObject([{ id: atRisk.id, risk: 'at_risk' }]);
  expect(second.riskCounts).toEqual(first.riskCounts);
  expect(second.summary).toEqual(first.summary);
  expect(second.nextCursor).toBe(atRisk.id);

  const last = await client.operations.dashboard({ ...filters, cursor: atRisk.id });
  expect(last.items).toMatchObject([{ id: blocked.id, risk: 'blocked', overdueTasks: 1 }]);
  expect(last.summary).toEqual(first.summary);
  expect(last.nextCursor).toBeNull();

  const selected = await client.operations.dashboard({
    ...filters,
    tourId: tour.id,
    risk: 'blocked',
    status: 'closed',
  });

  expect(selected.items.map(({ id }) => id)).toEqual([blocked.id]);
  expect(selected.riskCounts).toEqual({ ready: 0, at_risk: 0, blocked: 1 });
  expect(selected.summary).toMatchObject({ total: 1, blocked: 1, nextSeven: 0, nextThirty: 1 });
  await expect(
    client.operations.dashboard({
      ...filters,
      risk: 'blocked',
      cursor: ready.id,
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });

  const detail = await client.operations.readiness({ id: blocked.id });
  expect(selected.items[0]?.blocking).toEqual(detail.blocking);
  expect(selected.items[0]?.warnings).toEqual(detail.warnings);
});

it('shows live resource and supplier blockers after sign-off and does not return private terms', async () => {
  const { org, client, departure, input } = await fixture();
  const guide = await client.resources.create({ type: 'guide', name: 'Saraa' });
  const van = await client.resources.create({ type: 'vehicle', name: 'Small van', capacity: 1 });
  const driver = await client.resources.create({ type: 'driver', name: 'Bat' });

  const availability = {
    resourceId: guide.id,
    kind: 'leave' as const,
    startsLocal: `${departure.startDate}T08:00`,
    endsLocal: `${departure.startDate}T10:00`,
    description: 'private-blackout-detail',
  };

  const filters = { from: departure.startDate, to: departure.endDate };
  const reader = clientAs(org, [PERMISSIONS.view]);

  await client.assignments.assign({ departureId: departure.id, resourceId: guide.id });
  await client.assignments.assign({ departureId: departure.id, resourceId: driver.id });
  await client.operations.markReady({ id: departure.id });
  await client.resourceUnavailability.create({ ...availability, status: 'advisory' });

  const advisory = await reader.operations.dashboard(filters);
  expect(advisory.items).toMatchObject([
    {
      id: departure.id,
      guides: [{ id: guide.id }],
      drivers: [{ id: driver.id }],
      advisories: [{ id: guide.id }],
      risk: 'at_risk',
      conflicts: [],
    },
  ]);
  expect(advisory.items[0]?.blocking).toEqual([]);

  await client.resourceUnavailability.create({ ...availability, status: 'pending_resolution' });

  const service = await client.supplierCommitments.create({
    ...input,
    agreedAmount: 350_000,
    agreedCurrency: 'USD',
    notes: 'private-supplier-detail',
  });

  const requested = await client.supplierCommitments.update(
    changeFor(service, { action: 'request' }),
  );

  await client.supplierCommitments.update(
    changeFor(requested, { action: 'confirm', confirmedQuantity: 2 }),
  );

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(2),
  });

  await client.bookings.confirm({ id: booking.id });
  await client.assignments.assign({ departureId: departure.id, resourceId: van.id });

  const current = await reader.operations.dashboard(filters);
  const detail = await client.operations.readiness({ id: departure.id });
  expect(current.items[0]?.readyAt).toBeInstanceOf(Date);
  expect(current.summary).toMatchObject({
    blocked: 1,
    resourceConflicts: 1,
    supplierConfirmations: 1,
  });
  expect(current.items).toMatchObject([
    {
      id: departure.id,
      risk: 'blocked',
      blocking: detail.blocking,
      warnings: detail.warnings,
      suppliers: { outstanding: 1, partial: 1, overdue: 1 },
      conflicts: [{ id: guide.id }],
      vehicles: [{ id: van.id }],
    },
  ]);
  expect(detail.blocking.map(({ reason }) => reason)).toContain(
    'Vehicle capacity drops to {{seats}} during an assignment. Required capacity is {{confirmed}}.',
  );
  const payload = JSON.stringify(current);
  expect(payload).not.toContain('private-');
  expect(payload).not.toMatch(/agreedAmount|agreedCurrency|unitCost|bookingId|customerId/);

  await expect(reader.operations.manifest({ departureId: departure.id })).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(reader.operations.markReady({ id: departure.id })).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(clientAs(newOrg()).operations.dashboard(filters)).resolves.toMatchObject({
    riskCounts: { ready: 0, at_risk: 0, blocked: 0 },
    summary: { total: 0, blocked: 0, resourceConflicts: 0, supplierConfirmations: 0 },
    items: [],
  });
  await expect(clientAs(org, []).operations.dashboard(filters)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
});

it('uses organisation dates at the international date boundary and bounds custom ranges', async () => {
  const client = clientAs(newOrg());
  const { tour } = await openDeparture(client, 5, 60);
  const timezone = 'Pacific/Kiritimati';
  const instant = new Date(`${daysFromNow(2)}T12:00:00Z`);
  const today = dayIn(timezone, instant);
  const nextWeek = addDays(today, 7);
  const yesterday = addDays(today, -1);

  const overnight = await client.departures.create({
    tourId: tour.id,
    startDate: yesterday,
    endDate: today,
    capacity: 5,
    departureTime: '09:15',
  });

  const later = await client.departures.create({
    tourId: tour.id,
    startDate: nextWeek,
    capacity: 5,
  });

  await client.settings.update({ timezone });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(instant);

  try {
    const result = await client.operations.dashboard({ tourId: tour.id });
    expect(result).toMatchObject({
      from: today,
      to: addDays(today, 29),
      timezone,
      checkedLocal: `${today}T02:00`,
      summary: { today: 1, nextSeven: 1, nextThirty: 2, total: 2 },
    });
    expect(result.items).toMatchObject([
      { id: overnight.id, departureTime: '09:15' },
      { id: later.id },
    ]);
    const past = await client.operations.dashboard({ from: yesterday, to: yesterday });
    expect(past.summary).toMatchObject({ today: 0, nextSeven: 0, nextThirty: 0, total: 1 });

    await expect(
      client.operations.dashboard({ from: today, to: addDays(today, 90) }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(client.operations.dashboard({ from: today, to: yesterday })).rejects.toMatchObject(
      { code: 'BAD_REQUEST' },
    );
  } finally {
    vi.useRealTimers();
  }
});
