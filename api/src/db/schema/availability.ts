import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, text, timestamp } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { resources } from './operations.ts';

export const AVAILABILITY_KINDS = ['leave', 'maintenance', 'inspection', 'other'] as const;
export const OPEN_AVAILABILITY = ['active', 'pending_resolution', 'advisory'] as const;
export const AVAILABILITY_STATUSES = [...OPEN_AVAILABILITY, 'cancelled', 'resolved'] as const;
export const HARD_AVAILABILITY = ['active', 'pending_resolution'] as const;

export const resourceUnavailability = table(
  'resource_unavailability',
  {
    ...base(),
    resourceId: text().notNull(),
    kind: text({ enum: AVAILABILITY_KINDS }).notNull(),
    status: text({ enum: AVAILABILITY_STATUSES }).notNull(),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    description: text().notNull().default(''),
    version: integer().notNull().default(1),
    createdBy: text().notNull(),
    updatedBy: text().notNull(),
  },
  (t) => [
    index('tms_resource_unavailability_org_resource_idx').on(t.orgId, t.resourceId, t.startsAt),
    check('tms_resource_unavailability_window_check', sql`${t.startsAt} < ${t.endsAt}`),
    check(
      'tms_resource_unavailability_status_check',
      sql`${t.status} in ('active', 'pending_resolution', 'advisory', 'cancelled', 'resolved')`,
    ),
    check(
      'tms_resource_unavailability_kind_check',
      sql`${t.kind} in ('leave', 'maintenance', 'inspection', 'other')`,
    ),
    foreignKey({
      name: 'tms_resource_unavailability_resource_fk',
      columns: [t.orgId, t.resourceId],
      foreignColumns: [resources.orgId, resources.id],
    }),
  ],
);
