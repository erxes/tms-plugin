import { eq } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { resourceUnavailability } from '#/db/schema/availability.ts';
import { assignments } from '#/db/schema/operations.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const fixture = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { departure } = await openDeparture(client);
  const resource = await client.resources.create({ type: 'vehicle', name: 'Van' });

  const window = {
    orgId: org,
    resourceId: resource.id,
    startsAt: new Date('2030-04-01T01:00Z'),
    endsAt: new Date('2030-04-01T04:00Z'),
  };

  const assignment = { ...window, departureId: departure.id, createdBy: 'staff' };

  const period = {
    ...window,
    kind: 'maintenance' as const,
    createdBy: 'staff',
    updatedBy: 'staff',
  };

  const addAssignment = () =>
    withOrg(org, (tx) => tx.insert(assignments).values(assignment).returning());

  const addPeriod = (status: 'active' | 'pending_resolution') =>
    withOrg(org, (tx) =>
      tx
        .insert(resourceUnavailability)
        .values({ ...period, status })
        .returning(),
    );

  const activate = (id: string) =>
    withOrg(org, (tx) =>
      tx
        .update(resourceUnavailability)
        .set({ status: 'active' })
        .where(eq(resourceUnavailability.id, id)),
    );

  return { addAssignment, addPeriod, activate };
};

it('serializes mixed-window races at the database boundary', async () => {
  const { addAssignment, addPeriod } = await fixture();
  const results = await Promise.allSettled([addAssignment(), addPeriod('active')]);

  expect(results.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  const failure = results.find(({ status }) => status === 'rejected');
  expect(failure).toMatchObject({ reason: { cause: { code: '23P01' } } });
});

it('allows pending conflicts but rejects direct activation and new overlapping assignments', async () => {
  const { addAssignment, addPeriod, activate } = await fixture();

  await addAssignment();
  await expect(addPeriod('active')).rejects.toMatchObject({
    cause: { constraint: 'tms_resource_unavailability_assignment_conflict' },
  });
  const [pending] = await addPeriod('pending_resolution');
  await expect(activate(pending?.id ?? '')).rejects.toMatchObject({
    cause: { constraint: 'tms_resource_unavailability_assignment_conflict' },
  });
  await expect(addPeriod('pending_resolution')).rejects.toMatchObject({
    cause: { constraint: 'tms_resource_unavailability_no_overlap' },
  });
  await expect(addAssignment()).rejects.toMatchObject({
    cause: { constraint: 'tms_assignments_unavailability_conflict' },
  });
});

it('rejects nonexistent and repeated local times and shows the shorter DST day in the weekly calendar', async () => {
  const client = clientAs(newOrg());
  const resource = await client.resources.create({ type: 'guide', name: 'New York guide' });
  const input = { resourceId: resource.id, kind: 'leave' as const };

  await client.settings.update({ timezone: 'America/New_York' });

  for (const startsLocal of ['2027-03-14T02:30', '2027-11-07T01:30']) {
    await expect(
      client.resourceUnavailability.create({
        ...input,
        startsLocal,
        endsLocal: startsLocal.replace(/T.*/, 'T04:00'),
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Choose a time that occurs once in America/New_York',
    });
  }

  const block = await client.resourceUnavailability.create({
    ...input,
    startsLocal: '2027-03-14T01:30',
    endsLocal: '2027-03-14T03:30',
  });

  expect(block.endsAt.getTime() - block.startsAt.getTime()).toBe(3_600_000);

  const week = await client.assignments.week({
    date: '2027-03-14',
    type: 'guide',
    search: 'New York',
  });

  expect(week.unavailability).toMatchObject([
    { id: block.id, startsLocal: '2027-03-14T01:30', endsLocal: '2027-03-14T03:30' },
  ]);
  expect(week.timezone).toBe('America/New_York');
  const sunday = week.days.find((date) => date.date === '2027-03-14');

  expect((sunday?.endsAt.getTime() ?? 0) - (sunday?.startsAt.getTime() ?? 0)).toBe(23 * 3_600_000);
  expect(
    (await client.assignments.week({ date: '2027-03-14', type: 'driver' })).unavailability,
  ).toEqual([]);
});
