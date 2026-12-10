import { and, asc, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { TASK_KINDS, TASK_STATUSES, tasks } from '#/db/schema/tasks.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { settingsOf } from '../settings/settings.ts';
import { conflict, found, Id, Name, Text } from '../shared.ts';
import { say } from '#/sentences.ts';

const { orgId, followUpBasis, followUpVersion, ...columns } = getTableColumns(tasks);

const Task = createSelectSchema(tasks).omit({
  orgId: true,
  followUpBasis: true,
  followUpVersion: true,
});

const Fields = z.object({
  title: Name,
  kind: z.enum(TASK_KINDS).optional(),
  /** Part of the readiness checklist: the departure can't be marked ready until it's done. */
  required: z.boolean().optional(),
  assigneeUserId: Id.nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  notes: Text.optional(),
});

type TaskRow = z.infer<typeof Task>;

const announceAssignee = (tx: Tx, member: PluginMember, task: TaskRow) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.task.assigned',
    entityType: 'departure',
    entityId: task.departureId,
    payload: {
      taskId: task.id,
      departureId: task.departureId,
      title: task.title,
      assigneeUserId: task.assigneeUserId,
    },
    summary: task.assigneeUserId ? `Assigned: ${task.title}` : `Unassigned: ${task.title}`,
    actorUserId: member.userId,
  });

const loadTask = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(tasks).where(eq(tasks.id, id)))[0], 'No such task');

const assertDepartureOpen = async (tx: Tx, departureId: string) => {
  const [departure] = await tx
    .select({ status: departures.status })
    .from(departures)
    .where(eq(departures.id, departureId));

  if (!departure) throw conflict('No such departure');

  if (departure.status === 'cancelled' || departure.status === 'completed') {
    throw conflict('The departure is {{status}}', { status: departure.status });
  }
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List up to 500 tasks of a departure, or the member's own, by status, soonest due first",
  })
  .input(
    z.object({
      departureId: Id.optional(),
      /** Only the signed-in member's open tasks. */
      mine: z.boolean().default(false),
      statuses: z.array(z.enum(TASK_STATUSES)).optional(),
    }),
  )
  .output(z.array(Task))
  .handler(async ({ input, context: { tx, member } }) =>
    tx
      .select({
        ...columns,
        notes: sql<string>`case when ${tasks.supplierCommitmentId} is null then ${tasks.notes} else '' end`,
      })
      .from(tasks)
      .where(
        and(
          input.departureId ? eq(tasks.departureId, input.departureId) : undefined,
          input.mine ? eq(tasks.assigneeUserId, member.userId) : undefined,
          input.statuses?.length ? inArray(tasks.status, input.statuses) : undefined,
        ),
      )
      .orderBy(sql`${tasks.dueAt} asc nulls last`, asc(tasks.createdAt))
      .limit(500),
  );

const create = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      'Add a task to an open departure, due at an ISO date-time, and announce its assignee if one is set',
  })
  .input(Fields.extend({ departureId: Id }))
  .output(Task)
  .handler(async ({ input, context: { tx, member } }) => {
    await assertDepartureOpen(tx, input.departureId);

    const [saved] = await tx
      .insert(tasks)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(columns);

    const task = found(saved, 'The task was not saved');

    if (task.assigneeUserId) await announceAssignee(tx, member, task);

    return task;
  });

export const ensureChecklist = async (
  tx: Tx,
  member: PluginMember,
  departureId: string,
  requiredTitles: string[],
) => {
  const existing = await tx
    .select(columns)
    .from(tasks)
    .where(
      and(
        eq(tasks.departureId, departureId),
        eq(tasks.required, true),
        inArray(tasks.title, requiredTitles),
      ),
    );

  const missing = requiredTitles.filter((title) => !existing.some((task) => task.title === title));

  if (!missing.length) return existing;

  const added = await tx
    .insert(tasks)
    .values(
      missing.map((title) => ({
        orgId: member.orgId,
        departureId,
        title,
        required: true,
        createdBy: member.userId,
      })),
    )
    .returning(columns);

  return [...existing, ...added];
};

const addChecklist = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      "Add the organisation's readiness checklist to a departure as required tasks, skipping ones it already has",
  })
  .input(z.object({ departureId: Id }))
  .output(z.array(Task))
  .handler(async ({ input, context: { tx, member } }) => {
    await lockDeparture(tx, input.departureId);
    await assertDepartureOpen(tx, input.departureId);

    const { readinessChecklist } = await settingsOf(tx, member.orgId);

    return ensureChecklist(tx, member, input.departureId, readinessChecklist);
  });

const update = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      'Change, assign or complete a task; reopening a checklist task takes back the departure sign-off',
  })
  .input(Fields.partial().extend({ id: Id, status: z.enum(TASK_STATUSES).optional() }))
  .output(Task)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const current = await loadTask(tx, id);

    if (current.supplierCommitmentId)
      throw conflict('Manage this follow-up on its supplier commitment.');

    const completing = fields.status === 'completed' && current.status !== 'completed';

    const [task] = await tx
      .update(tasks)
      .set({
        ...fields,
        ...(fields.status
          ? {
              completedAt:
                fields.status === 'completed' ? (current.completedAt ?? new Date()) : null,
            }
          : {}),
      })
      .where(eq(tasks.id, id))
      .returning(columns);

    const assigned = found(task, 'No such task');

    if (fields.assigneeUserId !== undefined && fields.assigneeUserId !== current.assigneeUserId) {
      await announceAssignee(tx, member, assigned);
    }

    if (completing) {
      await publishEvent(tx, {
        orgId: member.orgId,
        type: 'tms.task.completed',
        entityType: 'departure',
        entityId: current.departureId,
        payload: {
          taskId: id,
          departureId: current.departureId,
          title: current.title,
          kind: current.kind,
        },
        summary: say('taskDone', { task: current.title }),
        actorUserId: member.userId,
      });
    }

    // Reopening a checklist item takes the departure's sign-off back.
    if (current.required && fields.status && fields.status !== 'completed') {
      await tx
        .update(departures)
        .set({ readyAt: null, readyBy: null })
        .where(
          and(
            eq(departures.id, current.departureId),
            inArray(departures.status, ['draft', 'open', 'closed']),
          ),
        );
    }

    return assigned;
  });

const remove = writes(PERMISSIONS.operationManage)
  .route({ summary: 'Delete a task' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) =>
    found(
      (
        await tx
          .delete(tasks)
          .where(and(eq(tasks.id, input.id), isNull(tasks.supplierCommitmentId)))
          .returning({ id: tasks.id })
      )[0],
      'No such task',
    ),
  );

export const taskProcedures = { list, create, addChecklist, update, remove };
