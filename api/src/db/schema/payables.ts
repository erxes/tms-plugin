import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, rate, table } from '../table.ts';
import { departures } from './catalog.ts';
import { supplierCommitments } from './commitments.ts';
import { suppliers } from './operations.ts';

export const PAYABLE_STATES = ['draft', 'approved', 'disputed', 'cancelled'] as const;
export const SUPPLIER_PAYMENT_METHODS = ['bank_transfer', 'cash'] as const;

export const supplierPayables = table(
  'supplier_payables',
  {
    ...base(),
    commitmentId: text().notNull(),
    commitmentVersion: integer().notNull(),
    departureId: text().notNull(),
    supplierId: text().notNull(),
    currency: text().notNull(),
    tourCurrency: text().notNull(),
    amount: money().notNull(),
    exchangeRate: rate().notNull(),
    dueDate: date({ mode: 'string' }).notNull(),
    invoiceReference: text().notNull(),
    evidenceFileId: text(),
    state: text({ enum: PAYABLE_STATES }).notNull().default('draft'),
    version: integer().notNull().default(1),
    reason: text(),
    createdBy: text().notNull(),
    requestHash: text().notNull(),
    lastTransitionId: text(),
    lastTransitionHash: text(),
  },
  (t) => [
    unique('tms_supplier_payables_org_id_key').on(t.orgId, t.id),
    uniqueIndex('tms_supplier_payables_open_commitment_key')
      .on(t.orgId, t.commitmentId)
      .where(sql`${t.state} <> 'cancelled'`),
    index('tms_supplier_payables_departure_idx').on(t.orgId, t.departureId, t.dueDate),
    check(
      'tms_supplier_payables_amount_check',
      sql`${t.amount} > 0 and ${t.exchangeRate} > 0
    and (${t.currency} <> ${t.tourCurrency} or ${t.exchangeRate} = 1)`,
    ),
    check(
      'tms_supplier_payables_state_check',
      sql`${t.state} in ('draft','approved','disputed','cancelled')`,
    ),
    foreignKey({
      name: 'tms_supplier_payables_commitment_fk',
      columns: [t.orgId, t.commitmentId],
      foreignColumns: [supplierCommitments.orgId, supplierCommitments.id],
    }),
    foreignKey({
      name: 'tms_supplier_payables_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }),
    foreignKey({
      name: 'tms_supplier_payables_supplier_fk',
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
  ],
);

/** Money already paid externally. The original amount is in its payable's currency. */
export const supplierPayablePayments = table(
  'supplier_payable_payments',
  {
    ...base(),
    payableId: text().notNull(),
    amount: money().notNull(),
    exchangeRate: rate().notNull(),
    paidOn: date({ mode: 'string' }).notNull(),
    method: text({ enum: SUPPLIER_PAYMENT_METHODS }).notNull(),
    reference: text().notNull(),
    evidenceFileId: text(),
    createdBy: text().notNull(),
    requestHash: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_supplier_payable_payments_reference_key').on(
      t.orgId,
      t.payableId,
      sql`lower(${t.reference})`,
    ),
    check(
      'tms_supplier_payable_payments_amount_check',
      sql`${t.amount} > 0 and ${t.exchangeRate} > 0`,
    ),
    check(
      'tms_supplier_payable_payments_method_check',
      sql`${t.method} in ('bank_transfer','cash')`,
    ),
    foreignKey({
      name: 'tms_supplier_payable_payments_payable_fk',
      columns: [t.orgId, t.payableId],
      foreignColumns: [supplierPayables.orgId, supplierPayables.id],
    }),
  ],
);
