import { eq } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS, REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { addDays, dayIn } from '#/lib/days.ts';
import { runCronJob, runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addMember, sentNotifications, sentToCustomers } from '#/test/fake-team.ts';
import { auditEntriesOf, type Client, clientAs, newOrg, daysFromNow } from '#/test/helpers.ts';
import { changeFor, fixture } from './commitment-fixture.ts';

serveApi();

afterEach(() => vi.useRealTimers());

type Input = Parameters<Client['supplierCommitments']['create']>[0];

const requested = async (
  f: Awaited<ReturnType<typeof fixture>>,
  overrides: Partial<Input> = {},
) => {
  const planned = await f.client.supplierCommitments.create({ ...f.input, ...overrides });

  return f.client.supplierCommitments.update(changeFor(planned, { action: 'request' }));
};

const followUps = async (client: Client, departureId: string, id: string) =>
  (await client.supplierCommitments.list({ departureId, id })).items[0]?.followUps ?? [];

const cron = async (orgId: string) => {
  expect((await runCronJob(orgId, REMIND_JOB)).status).toBe(204);
};

it('materializes a legacy request once under concurrent signed jobs and closes cancelled follow-ups', async () => {
  const f = await fixture();
  const row = await requested(f, { required: false, cancelBy: null });

  // Before 0041, requested commitments had no linked departure tasks.
  await withOrg(f.org, (tx) => tx.delete(tasks).where(eq(tasks.supplierCommitmentId, row.id)));

  const other = newOrg();

  await Promise.all([cron(f.org), cron(f.org), cron(other)]);
  await cron(f.org);

  expect(await f.client.tasks.list({ departureId: f.departure.id })).toMatchObject([
    {
      supplierCommitmentId: row.id,
      followUpKind: 'confirmation',
      status: 'pending',
      required: false,
    },
  ]);
  expect(await clientAs(other).tasks.list({})).toEqual([]);
  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { reason: 'awaiting_confirmation', state: 'overdue', day: f.input.confirmBy },
  ]);

  await f.client.supplierCommitments.update(
    changeFor(row, { action: 'cancel', reason: 'Cancelled test service' }),
  );
  await cron(f.org);
  expect(await f.client.tasks.list({ departureId: f.departure.id, statuses: ['pending'] })).toEqual(
    [],
  );
  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([{ state: 'resolved' }]);
  expect(await auditEntriesOf(f.org, 'tms.supplier_follow_up.closed')).toHaveLength(1);

  await runQueuedJobs(f.org);
  expect(sentNotifications(f.org)).toEqual([]);
  expect(sentToCustomers(f.org)).toEqual([]);
});

it('uses live commitment state for partial confirmation, reconfirmation and readiness', async () => {
  const f = await fixture();
  const row = await requested(f, { cancelBy: daysFromNow(1) });

  const partial = await f.client.supplierCommitments.update(
    changeFor(row, { action: 'confirm', confirmedQuantity: 2 }),
  );

  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { kind: 'confirmation', reason: 'partly_confirmed', state: 'overdue' },
    { kind: 'cancellation_deadline', state: 'due_soon' },
  ]);

  const next = await f.client.supplierCommitments.update(
    changeFor(partial, { action: 'edit', fields: { quantity: 5 } }),
  );

  expect(next.status).toBe('reconfirmation_required');

  const dashboard = await f.client.operations.dashboard({
    tourId: f.tour.id,
    from: f.departure.startDate,
    risk: 'blocked',
  });

  expect(dashboard.items).toMatchObject([
    {
      id: f.departure.id,
      supplierFollowUps: { dueSoon: 1, overdue: 1, reconfirmation: 1, resolved: 0 },
    },
  ]);
  expect(dashboard.summary.supplierFollowUps).toEqual(dashboard.items[0]?.supplierFollowUps);

  const confirmed = await f.client.supplierCommitments.update(
    changeFor(next, { action: 'confirm', confirmedQuantity: 5 }),
  );

  expect(confirmed.status).toBe('confirmed');
  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { kind: 'confirmation', state: 'resolved', reason: null },
    { kind: 'cancellation_deadline', state: 'due_soon' },
  ]);

  await f.client.departures.cancel({ id: f.departure.id, reason: 'Weather disruption' });
  await cron(f.org);
  expect(await f.client.tasks.list({ departureId: f.departure.id, statuses: ['pending'] })).toEqual(
    [],
  );
});

const checkedVersion = (
  row: { id: string; version: number },
  followUp?: { version: number; condition: string | null },
) => ({
  id: row.id,
  expectedCommitmentVersion: row.version,
  expectedVersion: followUp?.version ?? 0,
  expectedCondition: followUp?.condition ?? '',
  kind: 'confirmation' as const,
});

it('records follow-up, reassigns safely, rejects competing writes and keeps notes inside operations', async () => {
  const f = await fixture();
  const other = newOrg();
  addMember(f.org, 'responsible-a');
  addMember(f.org, 'responsible-b');
  addMember(other, 'other-org-user');

  const privateNote = 'Synthetic FIT contact field to keep private';

  const row = await requested(f, {
    cancelBy: null,
    agreedAmount: 5000,
    agreedCurrency: 'USD',
    notes: privateNote,
  });

  const [initial] = await followUps(f.client, f.departure.id, row.id);
  const day = daysFromNow(2);

  const input = {
    ...checkedVersion(row, initial),
    action: 'schedule' as const,
    day,
    assigneeUserId: 'responsible-a',
    note: privateNote,
  };

  const viewer = clientAs(f.org, [PERMISSIONS.view]);
  const manager = clientAs(f.org, [PERMISSIONS.view, PERMISSIONS.operationManage]);

  await expect(viewer.supplierCommitments.updateFollowUp(input)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(clientAs(other).supplierCommitments.updateFollowUp(input)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(
    manager.supplierCommitments.updateFollowUp({ ...input, assigneeUserId: 'other-org-user' }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

  const result = await manager.supplierCommitments.updateFollowUp(input);
  expect(result).toMatchObject({ assigneeUserId: 'responsible-a', day, notes: privateNote });
  expect(await manager.supplierCommitments.updateFollowUp(input)).toEqual(result);
  expect(await auditEntriesOf(f.org, 'tms.supplier_follow_up.updated')).toHaveLength(1);

  const reassign = {
    ...checkedVersion(row, result),
    action: 'schedule' as const,
    day,
    assigneeUserId: 'responsible-b',
  };

  const saved = await Promise.allSettled([
    manager.supplierCommitments.updateFollowUp(reassign),
    manager.supplierCommitments.updateFollowUp({ ...reassign, day: addDays(day, 1) }),
    cron(f.org),
  ]);

  expect(saved.slice(0, 2).filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(saved.slice(0, 2).filter(({ status }) => status === 'rejected')).toMatchObject([
    { reason: { code: 'CONFLICT' } },
  ]);

  const [current] = await followUps(manager, f.departure.id, row.id);
  expect(current).toMatchObject({ assigneeUserId: 'responsible-b', notes: privateNote });
  expect(
    JSON.stringify(await viewer.supplierCommitments.list({ departureId: f.departure.id })),
  ).not.toContain(privateNote);
  expect(JSON.stringify(await viewer.supplierCommitments.history({ id: row.id }))).not.toContain(
    privateNote,
  );
  expect(
    JSON.stringify(
      await viewer.operations.dashboard({ tourId: f.tour.id, from: f.departure.startDate }),
    ),
  ).not.toContain(privateNote);
  expect(JSON.stringify(await viewer.tasks.list({ departureId: f.departure.id }))).not.toContain(
    privateNote,
  );
  expect(
    (await manager.supplierCommitments.list({ departureId: f.departure.id })).items,
  ).toMatchObject([{ agreedAmount: null, agreedCurrency: null }]);
  expect(await manager.tasks.list({ departureId: f.departure.id, mine: true })).toEqual([]);

  const responsible = clientAs(f.org, [PERMISSIONS.view], 'responsible-b');
  expect((await responsible.operations.dashboard({})).assignedSupplierFollowUps).toMatchObject([
    { commitmentId: row.id, supplierName: f.supplier.name },
  ]);
  expect((await viewer.operations.dashboard({})).assignedSupplierFollowUps).toEqual([]);

  const [task] = await manager.tasks.list({ departureId: f.departure.id });
  const taskId = task?.id ?? '';
  await expect(manager.tasks.update({ id: taskId, status: 'completed' })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await expect(manager.tasks.remove({ id: taskId })).rejects.toMatchObject({ code: 'NOT_FOUND' });

  const resolution = { ...checkedVersion(row, current), action: 'resolve' as const };
  expect(await manager.supplierCommitments.updateFollowUp(resolution)).toMatchObject({
    state: 'resolved',
  });
  expect(await manager.supplierCommitments.updateFollowUp(resolution)).toMatchObject({
    state: 'resolved',
  });
  await cron(f.org);
  expect(await auditEntriesOf(f.org, 'tms.supplier_follow_up.resolved')).toHaveLength(1);
  expect(await followUps(manager, f.departure.id, row.id)).toMatchObject([{ state: 'resolved' }]);
  expect(
    (await viewer.operations.dashboard({ tourId: f.tour.id, from: f.departure.startDate })).items,
  ).toMatchObject([{ risk: 'blocked', supplierFollowUps: { resolved: 1 } }]);
});

it('advances the due state at organisation midnight independently of the scheduler', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });

  const day = dayIn('UTC');
  vi.setSystemTime(new Date(`${day}T15:59:00Z`));

  const f = await fixture();
  await f.client.settings.update({ timezone: 'Asia/Ulaanbaatar' });
  const row = await requested(f, { confirmBy: day, cancelBy: null });

  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { day, state: 'due_soon' },
  ]);
  vi.setSystemTime(new Date(`${day}T16:00:00Z`));
  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { day, state: 'overdue' },
  ]);

  await cron(f.org);
  expect(
    (await f.client.tasks.list({ departureId: f.departure.id }))[0]?.dueAt?.toISOString(),
  ).toBe(`${addDays(day, -1)}T16:00:00.000Z`);
});

it('uses the next local day if no confirmation deadline was agreed', async () => {
  const f = await fixture();
  const row = await requested(f, { confirmBy: null, cancelBy: null, required: false });

  expect(await followUps(f.client, f.departure.id, row.id)).toMatchObject([
    { day: addDays(dayIn('UTC'), 1), state: 'due_soon', reason: 'awaiting_confirmation' },
  ]);
});

it('refuses to place a cancellation follow-up after the service ends', async () => {
  const f = await fixture();
  const row = await requested(f, { endDate: f.departure.startDate, cancelBy: daysFromNow(1) });

  const followUp = (await followUps(f.client, f.departure.id, row.id)).find(
    ({ kind }) => kind === 'cancellation_deadline',
  );

  expect(f.departure.endDate > row.endDate).toBe(true);
  await expect(
    f.client.supplierCommitments.updateFollowUp({
      ...checkedVersion(row, followUp),
      kind: 'cancellation_deadline',
      action: 'schedule',
      day: f.departure.endDate,
      assigneeUserId: null,
    }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  expect(
    (await followUps(f.client, f.departure.id, row.id)).find(
      ({ kind }) => kind === 'cancellation_deadline',
    ),
  ).toEqual(followUp);
});
