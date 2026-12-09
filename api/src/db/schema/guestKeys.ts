import { sql } from 'drizzle-orm';
import { check, foreignKey, index, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { bookings, holds } from './bookings.ts';
import { channels } from './catalog.ts';

/** Why a guest key stopped working: claimed into an account, owned on sign-in, or the office. */
export const GUEST_KEY_ENDS = ['claimed', 'owned', 'office'] as const;

/**
 * A guest's key to one hold, and to the booking the hold becomes (`api/src/public/guestKeys.ts`):
 * 32 random bytes, kept as their SHA-256 and sealed with a key derived from the plugin secret,
 * so a retried create can answer with the same key. One working key per hold and per booking.
 */
export const guestKeys = table(
  'guest_keys',
  {
    ...base(),
    channelId: text().notNull(),
    holdId: text(),
    bookingId: text(),
    keyHash: text().notNull(),
    sealed: text().notNull(),
    recoveryCustomerId: text(),
    recoveryPortalId: text(),
    recoveryExpiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    revokedReason: text({ enum: GUEST_KEY_ENDS }),
  },
  (t) => [
    uniqueIndex('tms_guest_keys_org_hash_key').on(t.orgId, t.keyHash),
    uniqueIndex('tms_guest_keys_org_hold_key')
      .on(t.orgId, t.holdId)
      .where(sql`${t.holdId} is not null and ${t.revokedAt} is null`),
    uniqueIndex('tms_guest_keys_org_booking_key')
      .on(t.orgId, t.bookingId)
      .where(sql`${t.bookingId} is not null and ${t.revokedAt} is null`),
    index('tms_guest_keys_org_booking_idx').on(t.orgId, t.bookingId),
    check(
      'tms_guest_keys_subject_check',
      sql`${t.holdId} is not null or ${t.bookingId} is not null`,
    ),
    check(
      'tms_guest_keys_recovery_check',
      sql`(${t.recoveryCustomerId} is null and ${t.recoveryPortalId} is null and ${t.recoveryExpiresAt} is null) or (${t.recoveryCustomerId} is not null and ${t.recoveryPortalId} is not null and ${t.recoveryExpiresAt} is not null and ${t.bookingId} is not null and ${t.holdId} is null)`,
    ),
    check(
      'tms_guest_keys_revoked_check',
      sql`(${t.revokedAt} is null) = (${t.revokedReason} is null)`,
    ),
    foreignKey({
      name: 'tms_guest_keys_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
    foreignKey({
      name: 'tms_guest_keys_hold_fk',
      columns: [t.orgId, t.holdId],
      foreignColumns: [holds.orgId, holds.id],
    }),
    foreignKey({
      name: 'tms_guest_keys_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }),
  ],
);
