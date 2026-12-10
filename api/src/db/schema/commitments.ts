import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  unique,
} from 'drizzle-orm/pg-core';
import { base, money, quantity, table } from '../table.ts';
import { departures } from './catalog.ts';
import { COST_CATEGORIES, SERVICE_UNITS, suppliers, supplierServices } from './operations.ts';
import { quotations } from './sales.ts';

export const COMMITMENT_STATUSES = [
  'planned',
  'requested',
  'confirmed',
  'reconfirmation_required',
  'rejected',
  'cancelled',
] as const;

export const COMMITMENT_ACTIONS = [
  'plan',
  'edit',
  'request',
  'confirm',
  'reject',
  'cancel',
] as const;

export const supplierCommitments = table(
  'supplier_commitments',
  {
    ...base(),
    departureId: text().notNull(),
    quotationId: text(),
    sourceKey: text(),
    supplierId: text(),
    serviceId: text(),
    title: text().notNull(),
    category: text({ enum: COST_CATEGORIES }).notNull(),
    unit: text({ enum: SERVICE_UNITS }).notNull(),
    quantity: quantity(),
    confirmedQuantity: quantity(),
    required: boolean().notNull().default(false),
    startDate: date({ mode: 'string' }).notNull(),
    endDate: date({ mode: 'string' }).notNull(),
    startTime: text(),
    endTime: text(),
    confirmBy: date({ mode: 'string' }),
    cancelBy: date({ mode: 'string' }),
    reference: text().notNull().default(''),
    notes: text().notNull().default(''),
    evidenceFileId: text(),
    /** The total agreed for this commitment, in its own currency's minor units. */
    agreedAmount: money(),
    agreedCurrency: text(),
    status: text({ enum: COMMITMENT_STATUSES }).notNull().default('planned'),
    version: integer().notNull().default(1),
  },
  (t) => [
    unique('tms_supplier_commitments_org_id_key').on(t.orgId, t.id),
    unique('tms_supplier_commitments_source_key').on(
      t.orgId,
      t.departureId,
      t.quotationId,
      t.sourceKey,
    ),
    index('tms_supplier_commitments_org_departure_idx').on(t.orgId, t.departureId),
    index('tms_supplier_commitments_org_supplier_idx').on(t.orgId, t.supplierId),
    index('tms_supplier_commitments_org_service_idx').on(t.orgId, t.serviceId, t.startDate),
    check(
      'tms_supplier_commitments_terms_check',
      sql`
      ${t.startDate} <= ${t.endDate}
      and ((${t.startTime} is null and ${t.endTime} is null)
        or (${t.startTime} is not null and ${t.endTime} is not null
          and (${t.startDate}, ${t.startTime}) < (${t.endDate}, ${t.endTime})))
      and ((${t.agreedAmount} is null) = (${t.agreedCurrency} is null))
      and ((${t.quotationId} is null) = (${t.sourceKey} is null))
      and (${t.serviceId} is null or ${t.supplierId} is not null)
      and ${t.agreedAmount} >= 0 and ${t.quantity} > 0 and ${t.confirmedQuantity} > 0
      and ((${t.status} = 'confirmed') = (${t.confirmedQuantity} is not null))
    `,
    ),
    foreignKey({
      name: 'tms_supplier_commitments_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }),
    foreignKey({
      name: 'tms_supplier_commitments_quotation_fk',
      columns: [t.orgId, t.quotationId],
      foreignColumns: [quotations.orgId, quotations.id],
    }),
    foreignKey({
      name: 'tms_supplier_commitments_supplier_fk',
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
    foreignKey({
      name: 'tms_supplier_commitments_service_fk',
      columns: [t.orgId, t.serviceId],
      foreignColumns: [supplierServices.orgId, supplierServices.id],
    }),
  ],
);

export type CommitmentTerms = Omit<
  typeof supplierCommitments.$inferSelect,
  | 'id'
  | 'orgId'
  | 'createdAt'
  | 'updatedAt'
  | 'departureId'
  | 'quotationId'
  | 'sourceKey'
  | 'version'
>;

export const supplierCommitmentHistory = table(
  'supplier_commitment_history',
  {
    ...base(),
    commitmentId: text().notNull(),
    version: integer().notNull(),
    requestId: text().notNull(),
    requestHash: text().notNull(),
    action: text({ enum: COMMITMENT_ACTIONS }).notNull(),
    actorUserId: text().notNull(),
    reason: text(),
    terms: jsonb()
      .$type<CommitmentTerms & { supplierName: string | null; serviceName: string | null }>()
      .notNull(),
  },
  (t) => [
    unique('tms_supplier_commitment_history_version_key').on(t.orgId, t.commitmentId, t.version),
    unique('tms_supplier_commitment_history_request_key').on(t.orgId, t.commitmentId, t.requestId),
    foreignKey({
      name: 'tms_supplier_commitment_history_commitment_fk',
      columns: [t.orgId, t.commitmentId],
      foreignColumns: [supplierCommitments.orgId, supplierCommitments.id],
    }),
  ],
);
