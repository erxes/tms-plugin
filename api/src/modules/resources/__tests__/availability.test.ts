import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  auditEntriesOf,
  clientAs,
  daysFromNow,
  eventsOf,
  newOrg,
  openDeparture,
} from '#/test/helpers.ts';

const local = (date: string, time: string) => `${date}T${time}`;

it('holds leave and maintenance for drivers, guides and vehicles, keeping adjacent windows assignable', async () => {
  const client = clientAs(newOrg());
  const { departure } = await openDeparture(client);
  const day = departure.startDate;

  await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });

  for (const type of ['guide', 'driver', 'vehicle'] as const) {
    const resource = await client.resources.create({ type, name: type });
    const kind = type === 'vehicle' ? 'maintenance' : 'leave';

    const period = await client.resourceUnavailability.create({
      resourceId: resource.id,
      kind,
      startsLocal: local(day, '08:00'),
      endsLocal: local(day, '10:00'),
    });

    const plan = {
      departureId: departure.id,
      startsLocal: local(day, '09:00'),
      endsLocal: local(day, '10:00'),
    };

    const candidates = await client.assignments.candidates({ ...plan, type });

    expect(period.startsAt.toISOString()).toBe(`${day}T00:00:00.000Z`);
    expect(period.status).toBe('active');
    expect(candidates.items).toMatchObject([{ id: resource.id, unavailabilityKind: kind }]);

    await expect(
      client.assignments.assign({
        resourceId: resource.id,
        departureId: departure.id,
        startsAt: candidates.startsAt,
        endsAt: candidates.endsAt,
      }),
    ).rejects.toMatchObject({
      data: { code: 'RESOURCE_UNAVAILABLE', unavailabilityId: period.id },
    });

    await expect(
      client.resourceUnavailability.create({
        resourceId: resource.id,
        kind,
        startsLocal: local(day, '09:00'),
        endsLocal: local(day, '11:00'),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await expect(
      client.assignments.assign({
        departureId: departure.id,
        resourceId: resource.id,
        startsAt: new Date(`${day}T02:00:00Z`),
        endsAt: new Date(`${day}T03:00:00Z`),
      }),
    ).resolves.toMatchObject({ resourceId: resource.id });
  }
});

it('keeps existing assignments while a pending conflict blocks a previously signed-off departure', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { departure } = await openDeparture(client);
  const resource = await client.resources.create({ type: 'guide', name: 'Saraa' });

  const input = {
    resourceId: resource.id,
    kind: 'leave' as const,
    startsLocal: local(departure.startDate, '08:00'),
    endsLocal: local(departure.startDate, '10:00'),
  };

  const assignment = await client.assignments.assign({
    departureId: departure.id,
    resourceId: resource.id,
  });

  await client.operations.markReady({ id: departure.id });

  const advisory = await client.resourceUnavailability.create({ ...input, status: 'advisory' });
  expect((await client.operations.readiness({ id: departure.id })).ready).toBe(true);
  await expect(client.resourceUnavailability.create(input)).rejects.toMatchObject({
    code: 'CONFLICT',
    data: { departureId: departure.id, assignmentId: assignment.id },
  });

  const pending = await client.resourceUnavailability.create({
    ...input,
    status: 'pending_resolution',
  });

  expect((await client.resourceUnavailability.conflicts({ id: pending.id })).items).toMatchObject([
    { departureId: departure.id, id: assignment.id },
  ]);
  const readiness = await client.operations.readiness({ id: departure.id });
  expect(readiness.departure.readyAt).toBeInstanceOf(Date);
  expect(readiness).toMatchObject({
    ready: false,
    blocking: [{ params: { resources: 'Saraa' } }],
  });

  await expect(client.departures.start({ id: departure.id })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await expect(client.operations.markReady({ id: departure.id })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  const activate = { id: pending.id, expectedVersion: pending.version, status: 'active' as const };

  await expect(client.resourceUnavailability.update(activate)).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await client.assignments.list({ departureId: departure.id })).toHaveLength(1);
  await client.assignments.release({ id: assignment.id });
  const active = await client.resourceUnavailability.update(activate);

  expect(active).toMatchObject({ status: 'active', version: 2, updatedBy: `user-${org}` });
  await expect(client.resourceUnavailability.update(activate)).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await client.resourceUnavailability.update({
    id: advisory.id,
    expectedVersion: 1,
    status: 'cancelled',
  });

  const resolved = await client.resourceUnavailability.update({
    id: pending.id,
    expectedVersion: 2,
    status: 'resolved',
  });

  await expect(
    client.resourceUnavailability.update({ id: resolved.id, expectedVersion: 3, status: 'active' }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await client.assignments.assign({ departureId: departure.id, resourceId: resource.id });
  expect((await client.operations.readiness({ id: departure.id })).ready).toBe(true);
  const audit = await auditEntriesOf(org, 'tms.resource.unavailability_updated');
  expect(audit.at(-1)).toMatchObject({
    actor_user_id: `user-${org}`,
    target_id: resource.id,
    changes: { before: { status: 'active' }, after: { status: 'resolved' } },
  });
  expect(
    (await eventsOf(org)).filter(({ type }) => type === 'tms.resource.unavailability_changed'),
  ).toHaveLength(5);
});

it('serializes concurrent saves and restricts notes and writes by permission and organisation', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const other = clientAs(newOrg());
  const reader = clientAs(org, [PERMISSIONS.view]);
  const resource = await client.resources.create({ type: 'driver', name: 'Bataar' });

  const input = {
    resourceId: resource.id,
    kind: 'leave' as const,
    startsLocal: '2030-01-01T08:00',
    endsLocal: '2030-01-01T09:00',
    description: 'Manager note',
  };

  const results = await Promise.allSettled([
    client.resourceUnavailability.create(input),
    client.resourceUnavailability.create(input),
  ]);

  expect(results.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  const [row] = (await client.resourceUnavailability.list({ resourceId: resource.id })).items;

  expect(row).toMatchObject({ description: 'Manager note', version: 1 });
  expect(
    (await reader.resourceUnavailability.list({ resourceId: resource.id })).items,
  ).toMatchObject([{ description: '' }]);
  expect((await other.resourceUnavailability.list({ resourceId: resource.id })).items).toEqual([]);
  await expect(other.resourceUnavailability.conflicts({ id: row?.id ?? '' })).rejects.toMatchObject(
    { code: 'NOT_FOUND' },
  );
  await expect(other.resourceUnavailability.create(input)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(reader.resourceUnavailability.create(input)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });

  const first = { id: row?.id ?? '', expectedVersion: 1, endsLocal: '2030-01-01T09:30' };

  const edits = await Promise.allSettled([
    client.resourceUnavailability.update(first),
    client.resourceUnavailability.update({ ...first, endsLocal: '2030-01-01T10:30' }),
  ]);

  expect(edits.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  await expect(
    reader.resourceUnavailability.update({ ...first, expectedVersion: 2 }),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(
    other.resourceUnavailability.update({ ...first, expectedVersion: 2 }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('refuses moving an assignment into an unavailable period and preserves its original departure', async () => {
  const client = clientAs(newOrg());
  const { departure } = await openDeparture(client);
  const resource = await client.resources.create({ type: 'vehicle', name: 'Van' });

  const original = await client.assignments.assign({
    departureId: departure.id,
    resourceId: resource.id,
  });

  const start = daysFromNow(40);

  await client.resourceUnavailability.create({
    resourceId: resource.id,
    kind: 'inspection',
    startsLocal: local(start, '08:00'),
    endsLocal: local(start, '09:00'),
  });

  await expect(
    client.departures.update({ id: departure.id, startDate: start }),
  ).rejects.toMatchObject({ data: { code: 'RESOURCE_UNAVAILABLE' } });
  expect(await client.departures.get({ id: departure.id })).toMatchObject({
    startDate: departure.startDate,
  });
  expect(await client.assignments.list({ departureId: departure.id })).toMatchObject([
    { id: original.id, startsAt: original.startsAt, endsAt: original.endsAt },
  ]);
});
