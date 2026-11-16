import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { TASK_KINDS, TASK_STATUSES, tasks } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { conflict, found, Id, Name, Text } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(tasks);

const Task = createSelectSchema(tasks).omit({ orgId: true });

const Fields = z.object({
  title: Name,
  kind: z.enum(TASK_KINDS).optional(),
  /** Part of the readiness checklist: the departure can't be marked ready until it's done. */
  required: z.boolean().optional(),
  assigneeUserId: Id.nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  notes: Text.optional(),
});

/** The checklist a new departure usually starts with. */
const STANDARD_CHECKLIST = [
  'Assign the guide',
  'Assign the vehicle and driver',
  'Confirm supplier services',
  'Check the final passenger list',
  'Brief the guide',
] as const;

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
    throw conflict(`The departure is ${departure.status}`);
  }
};

const list = reads(PERMISSIONS.view)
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
      .select(columns)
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

/** Adds the standard readiness checklist tasks the departure doesn't have yet, and returns the set. */
const addChecklist = writes(PERMISSIONS.operationManage)
  .input(z.object({ departureId: Id }))
  .output(z.array(Task))
  .handler(async ({ input, context: { tx, member } }) => {
    await lockDeparture(tx, input.departureId);
    await assertDepartureOpen(tx, input.departureId);

    const existing = await tx
      .select(columns)
      .from(tasks)
      .where(
        and(
          eq(tasks.departureId, input.departureId),
          eq(tasks.required, true),
          inArray(tasks.title, [...STANDARD_CHECKLIST]),
        ),
      );

    const missing = STANDARD_CHECKLIST.filter(
      (title) => !existing.some((task) => task.title === title),
    );

    if (!missing.length) return existing;

    const added = await tx
      .insert(tasks)
      .values(
        missing.map((title) => ({
          orgId: member.orgId,
          departureId: input.departureId,
          title,
          required: true,
          createdBy: member.userId,
        })),
      )
      .returning(columns);

    return [...existing, ...added];
  });

const update = writes(PERMISSIONS.operationManage)
  .input(Fields.partial().extend({ id: Id, status: z.enum(TASK_STATUSES).optional() }))
  .output(Task)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const current = await loadTask(tx, id);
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
        summary: `Done: ${current.title}`,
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
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) =>
    found(
      (await tx.delete(tasks).where(eq(tasks.id, input.id)).returning({ id: tasks.id }))[0],
      'No such task',
    ),
  );

export const taskProcedures = { list, create, addChecklist, update, remove };
