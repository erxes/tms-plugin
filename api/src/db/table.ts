import { randomUUID } from 'node:crypto';
import { bigint, jsonb, numeric, pgTableCreator, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Every table is `tms_<name>`: the plugin shares core's database, and core
 * gives its role rights on its own tables only. Name indexes and constraints
 * in full (`tms_tours_org_code_key`).
 */
export const table = pgTableCreator((name) => `tms_${name}`);

/**
 * The columns every table starts with. `org_id` is the core organisation;
 * row-level security (`core_enable_tenant_rls` in the migration) shows each
 * transaction only its organisation's rows. Ids are text, so imported ids fit.
 */
export const base = () => ({
  id: text()
    .primaryKey()
    .$defaultFn(() => randomUUID()),
  orgId: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Money in the currency's smallest unit (core's rule): ₮1,500 → 150000, $12.50 → 1250. */
export const money = () => bigint({ mode: 'number' });

/** A quantity with up to 3 decimals (1.5 nights). */
export const quantity = () => numeric({ precision: 14, scale: 3, mode: 'number' });

export const percent = () => numeric({ precision: 5, scale: 2, mode: 'number' });

/** An exchange rate, kept with the amount it converted. */
export const rate = () => numeric({ precision: 18, scale: 8, mode: 'number' });

/**
 * A seller's own bank account travellers transfer to; staff confirm the payment by hand. Offered
 * only while `offered` is on and every field is filled. `bankCode` is one of core's
 * `MONGOLIAN_BANKS`.
 */
export interface BankTransferAccount {
  offered: boolean;
  bankCode: string | null;
  accountNumber: string;
  recipient: string;
}

export const bankTransferAccount = () => jsonb().$type<BankTransferAccount>();

/**
 * When a booking is paid: a deposit at booking (a percent of the total, or a fixed amount per
 * passenger), `installments` evenly spaced payments, and the balance `balanceDaysBefore` the
 * departure. A channel's own terms win over its tour's, and a tour's over the organisation's.
 */
export interface PaymentTerms {
  depositKind: 'percent' | 'per_passenger';
  deposit: number;
  balanceDaysBefore: number;
  installments: number;
}

/** All of it due on the day of departure. */
export const NO_DEPOSIT: PaymentTerms = {
  depositKind: 'percent',
  deposit: 0,
  balanceDaysBefore: 0,
  installments: 0,
};

export const paymentTerms = () => jsonb().$type<PaymentTerms>();
