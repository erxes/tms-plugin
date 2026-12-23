import {
  and,
  asc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  ne,
  notInArray,
  or,
} from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { SUPPLIER_FOLLOW_UP_KINDS, tasks } from '#/db/schema/tasks.ts';
import { inOrder } from '#/lib/sequence.ts';
import { startOfDay } from '#/lib/days.ts';
import { departureInChannel } from '../distribution/allocation.ts';
import { Day, Id } from '../shared.ts';
import {
  FOLLOW_UP_REASONS,
  FOLLOW_UP_STATES,
  FOLLOW_UP_TITLES,
  type FollowUpContext,
  type FollowUpDeparture,
  type FollowUpRule,
  type FollowUpTerms,
  followUpRules,
  followUpState,
} from './follow-up-rules.ts';

export type FollowUpTask = typeof tasks.$inferSelect;

export const FollowUp = z.object({
  kind: z.enum(SUPPLIER_FOLLOW_UP_KINDS),
  reason: z.enum(FOLLOW_UP_REASONS).nullable(),
  condition: z.string().nullable(),
  state: z.enum(FOLLOW_UP_STATES),
  day: Day,
  assigneeUserId: Id.nullable(),
  notes: z.string(),
  version: z.int().nonnegative(),
});

export const tasksOf = (tx: Tx, commitmentId: string) =>
  tx.select().from(tasks).where(eq(tasks.supplierCommitmentId, commitmentId));

const retained = (rule: FollowUpRule, task?: FollowUpTask) =>
  task?.followUpBasis === rule.basis ? task : undefined;

export const followUpDetails = (
  row: FollowUpTerms,
  departure: FollowUpDeparture,
  existing: FollowUpTask[],
  context: FollowUpContext,
  privateNotes: boolean,
): z.infer<typeof FollowUp>[] => {
  const rules = followUpRules(row, departure, context);

  return SUPPLIER_FOLLOW_UP_KINDS.flatMap<z.infer<typeof FollowUp>>((kind) => {
    const rule = rules.find((candidate) => candidate.kind === kind);
    const task = existing.find((candidate) => candidate.followUpKind === kind);

    if (!rule) {
      return task?.followUpDay
        ? [
            {
              kind,
              reason: null,
              condition: null,
              state: 'resolved',
              day: task.followUpDay,
              assigneeUserId: task.assigneeUserId,
              notes: privateNotes ? task.notes : '',
              version: task.followUpVersion,
            },
          ]
        : [];
    }

    const current = retained(rule, task);
    const day = current?.followUpDay ?? rule.day;

    return [
      {
        kind,
        reason: rule.reason,
        condition: rule.basis,
        state: current?.status === 'completed' ? 'resolved' : followUpState(day, context.today),
        day,
        assigneeUserId: task?.assigneeUserId ?? null,
        notes: privateNotes ? (task?.notes ?? '') : '',
        version: task?.followUpVersion ?? 0,
      },
    ];
  });
};

export const followUpTasksByCommitment = async (
  tx: Tx,
  ids: string[],
): Promise<Map<string | null, FollowUpTask[]>> =>
  ids.length
    ? Map.groupBy(
        await tx.select().from(tasks).where(inArray(tasks.supplierCommitmentId, ids)),
        (task) => task.supplierCommitmentId,
      )
    : new Map();

export const auditFollowUp = (
  tx: Tx,
  task: FollowUpTask,
  action: 'scheduled' | 'closed' | 'updated' | 'resolved',
  actor: string | null,
  noteRecorded = false,
) =>
  recordAudit(tx, {
    orgId: task.orgId,
    userId: actor,
    action: `tms.supplier_follow_up.${action}`,
    targetType: 'departure',
    targetId: task.departureId,
    changes: {
      taskId: task.id,
      commitmentId: task.supplierCommitmentId,
      kind: task.followUpKind,
      version: task.followUpVersion,
      dueDay: task.followUpDay,
      assigneeUserId: task.assigneeUserId,
      noteRecorded,
    },
  });

const closeInactive = async (tx: Tx, task: FollowUpTask) => {
  if (task.followUpBasis === null) return;

  const [closed] = await tx
    .update(tasks)
    .set({
      followUpBasis: null,
      status: 'completed',
      completedAt: task.completedAt ?? new Date(),
      followUpVersion: task.followUpVersion + 1,
    })
    .where(eq(tasks.id, task.id))
    .returning();

  if (closed) await auditFollowUp(tx, closed, 'closed', null);
};

const schedule = async (
  tx: Tx,
  orgId: string,
  commitmentId: string,
  departureId: string,
  rule: FollowUpRule,
  timezone: string,
  task?: FollowUpTask,
) => {
  const current = retained(rule, task);
  const day = current?.followUpDay ?? rule.day;
  const dueAt = startOfDay(day, timezone);

  if (current) {
    if (dueAt.getTime() !== current.dueAt?.getTime())
      await tx.update(tasks).set({ dueAt }).where(eq(tasks.id, current.id));

    return;
  }

  const fields = {
    title: FOLLOW_UP_TITLES[rule.kind],
    followUpBasis: rule.basis,
    followUpDay: day,
    dueAt,
    followUpVersion: (task?.followUpVersion ?? 0) + 1,
  };

  const [saved] = task
    ? await tx
        .update(tasks)
        .set({ ...fields, status: 'pending', completedAt: null })
        .where(eq(tasks.id, task.id))
        .returning()
    : await tx
        .insert(tasks)
        .values({
          ...fields,
          orgId,
          departureId,
          supplierCommitmentId: commitmentId,
          followUpKind: rule.kind,
          createdBy: 'system',
        })
        .returning();

  if (saved) await auditFollowUp(tx, saved, 'scheduled', null);
};

/** Caller holds the departure lock, also used by commitment transitions and cancellation. */
export const reconcileFollowUps = async (
  tx: Tx,
  orgId: string,
  row: FollowUpTerms,
  departure: FollowUpDeparture,
  context: FollowUpContext,
  existing: FollowUpTask[],
) => {
  const rules = followUpRules(row, departure, context);

  await inOrder(SUPPLIER_FOLLOW_UP_KINDS, async (kind) => {
    const rule = rules.find((candidate) => candidate.kind === kind);
    const task = existing.find((candidate) => candidate.followUpKind === kind);

    if (rule) await schedule(tx, orgId, row.id, departure.id, rule, context.timezone, task);
    else if (task) await closeInactive(tx, task);
  });
};

export const followUpsOnDeparture = (tx: Tx, departureId: string) =>
  tx
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.departureId, departureId),
        inArray(tasks.followUpKind, [...SUPPLIER_FOLLOW_UP_KINDS]),
      ),
    );

const { notes, title, agreedAmount, agreedCurrency, reference, evidenceFileId, ...terms } =
  getTableColumns(supplierCommitments);

export const dashboardFollowUps = async (tx: Tx, ids: string[], context: FollowUpContext) => {
  const commitments = await tx
    .select({
      ...terms,
      departure: {
        id: departures.id,
        status: departures.status,
        startDate: departures.startDate,
        endDate: departures.endDate,
      },
    })
    .from(supplierCommitments)
    .innerJoin(departures, eq(departures.id, supplierCommitments.departureId))
    .where(inArray(supplierCommitments.departureId, ids));

  const byCommitment = await followUpTasksByCommitment(
    tx,
    commitments.map(({ id }) => id),
  );

  const byDeparture = Map.groupBy(commitments, ({ departureId }) => departureId);

  return new Map(
    [...byDeparture].map(([id, rows]) => {
      const details = rows.flatMap((row) =>
        followUpDetails(row, row.departure, byCommitment.get(row.id) ?? [], context, false),
      );

      return [
        id,
        {
          scheduled: details.filter(({ state }) => state === 'scheduled').length,
          dueSoon: details.filter(({ state }) => state === 'due_soon').length,
          overdue: details.filter(({ state }) => state === 'overdue').length,
          reconfirmation: details.filter(
            ({ state, reason }) => state !== 'resolved' && reason === 'reconfirmation_required',
          ).length,
          resolved: details.filter(({ state }) => state === 'resolved').length,
        },
      ];
    }),
  );
};

export const AssignedFollowUp = FollowUp.pick({ kind: true, day: true, state: true }).extend({
  commitmentId: Id,
  departureId: Id,
  departureCode: z.string(),
  supplierName: z.string().nullable(),
});

export const assignedFollowUps = async (
  tx: Tx,
  userId: string,
  today: string,
  channelId?: string,
) => {
  const rows = await tx
    .select({
      commitmentId: supplierCommitments.id,
      departureId: departures.id,
      departureCode: departures.code,
      supplierName: suppliers.name,
      kind: tasks.followUpKind,
      day: tasks.followUpDay,
    })
    .from(tasks)
    .innerJoin(supplierCommitments, eq(supplierCommitments.id, tasks.supplierCommitmentId))
    .innerJoin(departures, eq(departures.id, tasks.departureId))
    .leftJoin(suppliers, eq(suppliers.id, supplierCommitments.supplierId))
    .where(
      and(
        departureInChannel(tx, channelId),
        eq(tasks.assigneeUserId, userId),
        ne(tasks.status, 'completed'),
        isNotNull(tasks.followUpBasis),
        ne(supplierCommitments.status, 'cancelled'),
        notInArray(departures.status, ['cancelled', 'completed']),
        gte(departures.endDate, today),
        or(
          ne(tasks.followUpKind, 'cancellation_deadline'),
          gte(supplierCommitments.endDate, today),
        ),
      ),
    )
    .orderBy(asc(tasks.dueAt), asc(tasks.id))
    .limit(5);

  return rows.flatMap(({ kind, day, ...fields }) =>
    kind && day ? [{ ...fields, kind, day, state: followUpState(day, today) }] : [],
  );
};

export const closeDepartureFollowUps = async (tx: Tx, departureId: string) =>
  inOrder(await followUpsOnDeparture(tx, departureId), (task) => closeInactive(tx, task));
