import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { departures } from './catalog.ts';
import { supplierCommitments } from './commitments.ts';

export const TASK_KINDS = ['preparation', 'during', 'post', 'incident'] as const;
export const SUPPLIER_FOLLOW_UP_KINDS = ['confirmation', 'cancellation_deadline'] as const;
export const TASK_STATUSES = ['pending', 'in_progress', 'blocked', 'completed'] as const;

/**
 * Operational work for a departure: the readiness checklist (`required`),
 * work during the tour and incidents.
 */
export const tasks = table(
  'tasks',
  {
    ...base(),
    departureId: text().notNull(),
    title: text().notNull(),
    kind: text({ enum: TASK_KINDS }).notNull().default('preparation'),
    required: boolean().notNull().default(false),
    assigneeUserId: text(),
    dueAt: timestamp({ withTimezone: true }),
    status: text({ enum: TASK_STATUSES }).notNull().default('pending'),
    completedAt: timestamp({ withTimezone: true }),
    notes: text().notNull().default(''),
    createdBy: text().notNull(),
    supplierCommitmentId: text(),
    followUpKind: text({ enum: SUPPLIER_FOLLOW_UP_KINDS }),
    /** Fingerprint of operational terms. Clearing it closes an inactive issue. */
    followUpBasis: text(),
    followUpDay: date({ mode: 'string' }),
    followUpVersion: integer().notNull().default(0),
  },
  (t) => [
    unique('tms_tasks_org_supplier_follow_up_key').on(
      t.orgId,
      t.supplierCommitmentId,
      t.followUpKind,
    ),
    check(
      'tms_tasks_supplier_follow_up_check',
      sql`
      (${t.supplierCommitmentId} is null and ${t.followUpKind} is null
        and ${t.followUpBasis} is null and ${t.followUpDay} is null and ${t.followUpVersion} = 0)
      or (${t.supplierCommitmentId} is not null
        and coalesce(${t.followUpKind} in ('confirmation', 'cancellation_deadline'), false)
        and ${t.followUpDay} is not null and ${t.followUpVersion} > 0 and not ${t.required}
        and (${t.followUpBasis} is not null or ${t.status} = 'completed'))
    `,
    ),
    index('tms_tasks_org_departure_idx').on(t.orgId, t.departureId, t.status),
    index('tms_tasks_org_assignee_idx').on(t.orgId, t.assigneeUserId, t.status),
    foreignKey({
      name: 'tms_tasks_supplier_commitment_fk',
      columns: [t.orgId, t.supplierCommitmentId],
      foreignColumns: [supplierCommitments.orgId, supplierCommitments.id],
    }),
    foreignKey({
      name: 'tms_tasks_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
  ],
);
