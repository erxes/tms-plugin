import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { bookings } from './bookings.ts';

// What travellers ask of the office from their account.

export const CANCELLATION_REQUEST_STATUSES = ['pending', 'approved', 'rejected'] as const;

/**
 * A traveller's request, from their account, to cancel their booking. Nothing is cancelled and no
 * seat is freed until the office approves it, which cancels the booking as staff do; one request
 * waits per booking at a time. The refund is the policy's estimate when asked, worked out again
 * when the office cancels.
 */
export const cancellationRequests = table(
  'cancellation_requests',
  {
    ...base(),
    bookingId: text().notNull(),
    /** The core customer who asked: the booking's online owner. */
    customerId: text().notNull(),
    reason: text().notNull().default(''),
    status: text({ enum: CANCELLATION_REQUEST_STATUSES }).notNull().default('pending'),
    estimatedRefundPercent: integer().notNull(),
    estimatedRefund: money().notNull(),
    decidedBy: text(),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text().notNull().default(''),
  },
  (t) => [
    uniqueIndex('tms_cancellation_requests_org_pending_key')
      .on(t.orgId, t.bookingId)
      .where(sql`${t.status} = 'pending'`),
    index('tms_cancellation_requests_org_booking_idx').on(t.orgId, t.bookingId),
    index('tms_cancellation_requests_org_status_idx').on(t.orgId, t.status, t.createdAt),
    check(
      'tms_cancellation_requests_decided_check',
      sql`(${t.status} = 'pending') = (${t.decidedAt} is null)`,
    ),
    check(
      'tms_cancellation_requests_estimate_check',
      sql`${t.estimatedRefund} >= 0 and ${t.estimatedRefundPercent} between 0 and 100`,
    ),
    foreignKey({
      name: 'tms_cancellation_requests_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }),
  ],
);
