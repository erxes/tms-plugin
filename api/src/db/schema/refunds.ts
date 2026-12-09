import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { payments } from './bookings.ts';

/** A refund request reserved before contacting Core. Core holds the financial history. */
export const refundAttempts = table(
  'refund_attempts',
  {
    ...base(),
    bookingId: text().notNull(),
    paymentId: text().notNull(),
    requestKey: text().notNull(),
    fingerprint: text().notNull(),
    amount: money().notNull(),
    manual: boolean().notNull(),
    status: text({ enum: ['pending', 'uncertain', 'succeeded', 'rejected'] })
      .notNull()
      .default('pending'),
  },
  (t) => [
    unique('tms_refund_attempts_org_request_key').on(t.orgId, t.requestKey),
    uniqueIndex('tms_refund_attempts_one_active_key')
      .on(t.orgId, t.bookingId)
      .where(sql`${t.status} in ('pending', 'uncertain')`),
    check('tms_refund_attempts_amount_check', sql`${t.amount} > 0`),
    check(
      'tms_refund_attempts_status_check',
      sql`${t.status} in ('pending', 'uncertain', 'succeeded', 'rejected')`,
    ),
    foreignKey({
      name: 'tms_refund_attempts_payment_fk',
      columns: [t.orgId, t.bookingId, t.paymentId],
      foreignColumns: [payments.orgId, payments.bookingId, payments.id],
    }),
  ],
);
