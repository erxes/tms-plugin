import { sql } from 'drizzle-orm';
import {
  check,
  boolean,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, quantity, rate, table } from '../table.ts';
import { departures } from './catalog.ts';

export const RESOURCE_TYPES = [
  'guide',
  'driver',
  'vehicle',
  'equipment',
  'staff',
  'other',
] as const;

export const PERSON_RESOURCE_TYPES = ['guide', 'driver', 'staff'] as const;

export const RESOURCE_MEMBER_INDEX = 'tms_resources_org_user_key';

export const RESOURCE_STATUSES = ['active', 'blocked', 'inactive'] as const;
export const SUPPLIER_STATUSES = ['pending', 'approved', 'inactive'] as const;

export const SUPPLIER_COMPANY_INDEX = 'tms_suppliers_org_company_key';

export const SERVICE_UNITS = [
  'per_person',
  'per_group',
  'per_day',
  'per_night',
  'per_unit',
] as const;

export const TASK_KINDS = ['preparation', 'during', 'post', 'incident'] as const;
export const TASK_STATUSES = ['pending', 'in_progress', 'blocked', 'completed'] as const;

export const COST_CATEGORIES = [
  'accommodation',
  'transport',
  'guide',
  'meals',
  'activity',
  'fees',
  'other',
] as const;

export const COST_STATUSES = ['planned', 'recorded', 'approved'] as const;

/**
 * A guide, driver, vehicle or other thing a departure needs. A person may be
 * a core team member (`user_id`).
 */
export const resources = table(
  'resources',
  {
    ...base(),
    type: text({ enum: RESOURCE_TYPES }).notNull(),
    name: text().notNull(),
    userId: text(),
    /** Seats, for a vehicle. */
    capacity: integer(),
    skills: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    languages: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    license: text().notNull().default(''),
    costRate: money(),
    currency: text(),
    status: text({ enum: RESOURCE_STATUSES }).notNull().default('active'),
    notes: text().notNull().default(''),
  },
  (t) => [
    index('tms_resources_org_type_idx').on(t.orgId, t.type, t.name),
    unique('tms_resources_org_id_key').on(t.orgId, t.id),
    uniqueIndex(RESOURCE_MEMBER_INDEX)
      .on(t.orgId, t.userId)
      .where(sql`${t.userId} is not null`),
  ],
);

/**
 * A resource booked for a departure over a time window. Two windows of one resource never overlap
 * while both hold it: `tms_assignments_no_overlap` in `drizzle/0017_assignment_overlap.sql`.
 */
export const assignments = table(
  'assignments',
  {
    ...base(),
    departureId: text().notNull(),
    resourceId: text().notNull(),
    role: text().notNull().default(''),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    /** Its departure was cancelled: kept as history, and the resource is free again. */
    freedAt: timestamp({ withTimezone: true }),
    notes: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    index('tms_assignments_org_departure_idx').on(t.orgId, t.departureId),
    index('tms_assignments_org_resource_idx').on(t.orgId, t.resourceId, t.startsAt),
    check('tms_assignments_window_check', sql`${t.startsAt} < ${t.endsAt}`),
    foreignKey({
      name: 'tms_assignments_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_assignments_resource_fk',
      columns: [t.orgId, t.resourceId],
      foreignColumns: [resources.orgId, resources.id],
    }),
  ],
);

/** A company that serves tours: hotels, transport, restaurants. May be a core company. */
export const suppliers = table(
  'suppliers',
  {
    ...base(),
    name: text().notNull(),
    type: text().notNull().default(''),
    companyId: text(),
    /** Core deleted the company: the supplier keeps its own details, and the link job leaves it. */
    companyDeletedAt: timestamp({ withTimezone: true }),
    contactName: text().notNull().default(''),
    email: text().notNull().default(''),
    phone: text().notNull().default(''),
    serviceArea: text().notNull().default(''),
    contractReference: text().notNull().default(''),
    paymentTerms: text().notNull().default(''),
    currency: text(),
    /** 1–5, from delivered services. */
    rating: integer(),
    status: text({ enum: SUPPLIER_STATUSES }).notNull().default('pending'),
    notes: text().notNull().default(''),
    syncedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex(SUPPLIER_COMPANY_INDEX)
      .on(t.orgId, t.companyId)
      .where(sql`${t.companyId} is not null`),
    index('tms_suppliers_org_name_idx').on(t.orgId, t.name),
    unique('tms_suppliers_org_id_key').on(t.orgId, t.id),
  ],
);

export const supplierServices = table(
  'supplier_services',
  {
    ...base(),
    supplierId: text().notNull(),
    name: text().notNull(),
    category: text({ enum: COST_CATEGORIES }).notNull().default('other'),
    unit: text({ enum: SERVICE_UNITS }).notNull().default('per_person'),
    unitCost: money().notNull(),
    currency: text().notNull(),
    capacity: integer(),
    active: boolean().notNull().default(true),
    notes: text().notNull().default(''),
  },
  (t) => [
    index('tms_supplier_services_org_supplier_idx').on(t.orgId, t.supplierId),
    unique('tms_supplier_services_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_supplier_services_supplier_fk',
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }).onDelete('cascade'),
  ],
);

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
  },
  (t) => [
    index('tms_tasks_org_departure_idx').on(t.orgId, t.departureId, t.status),
    index('tms_tasks_org_assignee_idx').on(t.orgId, t.assigneeUserId, t.status),
    foreignKey({
      name: 'tms_tasks_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
  ],
);

/**
 * A cost line of a departure: planned first, its actual recorded once the
 * tour runs. The planned and actual rates each convert a unit of the line's
 * currency into the tour's currency.
 */
export const costs = table(
  'costs',
  {
    ...base(),
    departureId: text().notNull(),
    category: text({ enum: COST_CATEGORIES }).notNull(),
    description: text().notNull().default(''),
    supplierId: text(),
    serviceId: text(),
    resourceId: text(),
    currency: text().notNull(),
    exchangeRate: rate().notNull().default(1),
    plannedRateVerified: boolean().notNull().default(false),
    actualExchangeRate: rate(),
    plannedQuantity: quantity().notNull(),
    plannedUnitCost: money().notNull(),
    actualQuantity: quantity(),
    actualUnitCost: money(),
    status: text({ enum: COST_STATUSES }).notNull().default('planned'),
    recordedAt: timestamp({ withTimezone: true }),
    approvedAt: timestamp({ withTimezone: true }),
    approvedBy: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('tms_costs_org_departure_idx').on(t.orgId, t.departureId),
    foreignKey({
      name: 'tms_costs_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_costs_supplier_fk',
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
    foreignKey({
      name: 'tms_costs_service_fk',
      columns: [t.orgId, t.serviceId],
      foreignColumns: [supplierServices.orgId, supplierServices.id],
    }),
    foreignKey({
      name: 'tms_costs_resource_fk',
      columns: [t.orgId, t.resourceId],
      foreignColumns: [resources.orgId, resources.id],
    }),
  ],
);
