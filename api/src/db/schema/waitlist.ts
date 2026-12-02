import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { bookings, holds } from './bookings.ts';
import { channels, departures } from './catalog.ts';

/**
 * `waiting` for seats; `offered`: a hold keeps seats for them until it lapses (`expired`);
 * `converted`: the hold became a booking; `removed` by a member.
 */
export const WAITLIST_STATUSES = ['waiting', 'offered', 'converted', 'expired', 'removed'] as const;

export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

/**
 * A traveller waiting for seats on a sold-out departure, first come first offered. Freed seats
 * go to the first entries they fit, as a hold the traveller confirms like any other.
 */
export const waitlist = table(
  'waitlist',
  {
    ...base(),
    departureId: text().notNull(),
    /** The core customer waiting. */
    customerId: text().notNull(),
    /** The channel they asked on: an offer keeps that channel's seats. */
    channelId: text(),
    seats: integer().notNull(),
    note: text().notNull().default(''),
    status: text({ enum: WAITLIST_STATUSES }).notNull().default('waiting'),
    /** The hold of the latest offer. */
    holdId: text(),
    bookingId: text(),
    /** A retried join with the same key returns the first entry. */
    idempotencyKey: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('tms_waitlist_org_departure_idx').on(t.orgId, t.departureId, t.status, t.createdAt),
    index('tms_waitlist_org_customer_idx').on(t.orgId, t.customerId),
    uniqueIndex('tms_waitlist_org_hold_key')
      .on(t.orgId, t.holdId)
      .where(sql`${t.holdId} is not null`),
    uniqueIndex('tms_waitlist_org_idempotency_key')
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('tms_waitlist_seats_check', sql`${t.seats} between 1 and 500`),
    foreignKey({
      name: 'tms_waitlist_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_waitlist_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
    foreignKey({
      name: 'tms_waitlist_hold_fk',
      columns: [t.orgId, t.holdId],
      foreignColumns: [holds.orgId, holds.id],
    }),
    foreignKey({
      name: 'tms_waitlist_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }),
  ],
);
