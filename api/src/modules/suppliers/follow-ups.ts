import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { SUPPLIER_FOLLOW_UP_KINDS, tasks } from '#/db/schema/tasks.ts';
import { startOfDay } from '#/lib/days.ts';
import { callsCore } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, Day, found, Id, refuse, Text } from '../shared.ts';
import { loadCommitment } from './commitment-model.ts';
import { lockCommitmentDeparture } from './commitment-readiness.ts';
import { followUpContext, followUpRules, type FollowUpDeparture } from './follow-up-rules.ts';
import {
  auditFollowUp,
  FollowUp,
  followUpDetails,
  reconcileFollowUps,
  tasksOf,
} from './follow-up-tasks.ts';

export const canManageFollowUps = (member: PluginMember) =>
  member.can(PERMISSIONS.operationManage) && member.canChange();

const Change = z
  .object({
    id: Id,
    kind: z.enum(SUPPLIER_FOLLOW_UP_KINDS),
    expectedVersion: z.int().nonnegative(),
    expectedCondition: z.string().regex(/^[a-f0-9]{64}$/),
    expectedCommitmentVersion: z.int().positive(),
  })
  .and(
    z.discriminatedUnion('action', [
      z.object({
        action: z.literal('schedule'),
        day: Day,
        assigneeUserId: Id.nullable(),
        note: Text.optional(),
      }),
      z.object({ action: z.literal('resolve'), note: Text.optional() }),
    ]),
  );

type Change = z.infer<typeof Change>;

const checkAssignee = async (member: PluginMember, id: string) => {
  const { data } = await core
    .forOrg(member.orgId)
    .users.list({ ids: id, isActive: true, limit: 1 });

  if (!data.some((candidate) => candidate.id === id))
    throw refuse('BAD_REQUEST', 'Select an active member of this organisation.');
};

const save = async (tx: Tx, member: PluginMember, input: Change, departure: FollowUpDeparture) => {
  const row = await loadCommitment(tx, input.id);
  const context = followUpContext(await timezoneOf(tx));
  const rule = followUpRules(row, departure, context).find(({ kind }) => kind === input.kind);

  if (!rule) throw conflict('This supplier follow-up is no longer needed.');

  if (row.version !== input.expectedCommitmentVersion || rule.basis !== input.expectedCondition)
    throw conflict('The supplier commitment changed. Reload before saving.');

  const existing = await tasksOf(tx, row.id);
  const before = existing.find((task) => task.followUpKind === input.kind);

  await reconcileFollowUps(tx, member.orgId, row, departure, context, existing);

  const task = found(
    (await tasksOf(tx, row.id)).find((candidate) => candidate.followUpKind === input.kind),
    'No such supplier follow-up',
  );

  const status = input.action === 'resolve' ? 'completed' : 'pending';

  const day = found(
    input.action === 'schedule' ? input.day : (task.followUpDay ?? undefined),
    'No follow-up date',
  );

  const assigneeUserId = input.action === 'schedule' ? input.assigneeUserId : task.assigneeUserId;
  const notes = input.note ?? task.notes;

  const same =
    task.status === status &&
    task.followUpDay === day &&
    task.assigneeUserId === assigneeUserId &&
    task.notes === notes;

  const result = (saved: typeof task) =>
    found(
      followUpDetails(row, departure, [saved], context, true).find(
        ({ kind }) => kind === input.kind,
      ),
      'No such supplier follow-up',
    );

  if (same) return result(task);

  const lastDay =
    input.kind === 'cancellation_deadline' && row.endDate < departure.endDate
      ? row.endDate
      : departure.endDate;

  if (input.action === 'schedule' && (input.day < context.today || input.day > lastDay))
    throw refuse('BAD_REQUEST', 'Choose a follow-up date between {{from}} and {{until}}.', {
      from: context.today,
      until: lastDay,
    });

  if (input.expectedVersion !== (before?.followUpVersion ?? 0))
    throw conflict('The supplier follow-up changed. Reload before saving.');

  const [saved] = await tx
    .update(tasks)
    .set({
      status,
      followUpDay: day,
      dueAt: startOfDay(day, context.timezone),
      assigneeUserId,
      notes,
      completedAt: status === 'completed' ? new Date() : null,
      followUpVersion: task.followUpVersion + 1,
    })
    .where(eq(tasks.id, task.id))
    .returning();

  const updated = found(saved, 'No such supplier follow-up');
  await auditFollowUp(
    tx,
    updated,
    input.action === 'resolve' ? 'resolved' : 'updated',
    member.userId,
    input.note !== undefined && input.note !== task.notes,
  );

  return result(updated);
};

export const updateFollowUp = callsCore(PERMISSIONS.operationManage, PERMISSIONS.view)
  .route({ summary: 'Record a supplier follow-up, reassign or reschedule it, or mark it resolved' })
  .input(Change)
  .output(FollowUp)
  .handler(async ({ input, context: { member } }) => {
    const first = await withOrg(member.orgId, (tx) => loadCommitment(tx, input.id));

    if (input.action === 'schedule' && input.assigneeUserId)
      await checkAssignee(member, input.assigneeUserId);

    return withOrg(member.orgId, async (tx) =>
      save(tx, member, input, await lockCommitmentDeparture(tx, first.departureId)),
    );
  });
