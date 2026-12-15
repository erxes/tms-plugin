import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { type GUEST_KEY_ENDS, guestKeys } from '#/db/schema/guestKeys.ts';
import { channels, departures } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { recordAudit } from '#/db/outbox.ts';
import { reads, writes } from '#/orpc.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { found, Id } from '../shared.ts';
import { lockBooking } from './model.ts';

// A guest's key to the hold they placed and the booking it becomes: 32 random bytes, never
// derived from an id. TMS keeps its SHA-256, to find it, and a copy sealed with AES-256-GCM under
// a key derived from the plugin secret, so a retried create answers with the same key.
// docs/browser-booking-access.md has the rules.

/** How guests send it: `X-Booking-Key: tgk_…`. */
const newGuestKey = () => `tgk_${randomBytes(32).toString('base64url')}`;

const GuestKey = z.string().regex(/^tgk_[\w-]{43}$/);

export const RecoveryCode = z.string().regex(/^trk_[\w-]{43}$/);

export const newRecoveryCode = () => `trk_${randomBytes(32).toString('base64url')}`;

/** A booking's key works until this long after its trip ends. */
export const KEY_DAYS_AFTER_TRIP = 30;

const SEAL = Buffer.from(
  hkdfSync('sha256', config.pluginSecret, '', 'tms guest booking key seal v1', 32),
);

export const guestKeyHash = (key: string) => createHash('sha256').update(key).digest('base64url');

export const sealGuestKey = (key: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', SEAL, iv);
  const sealed = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);

  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url')}`;
};

/** The key a sealed copy holds; null when the plugin secret changed since it was sealed. */
const unseal = (sealed: string) => {
  const bytes = Buffer.from(sealed.slice(3), 'base64url');

  try {
    const decipher = createDecipheriv('aes-256-gcm', SEAL, bytes.subarray(0, 12));

    decipher.setAuthTag(bytes.subarray(12, 28));

    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch (error) {
    logger.warn({ err: error }, 'a guest key could not be unsealed: the plugin secret changed');

    return null;
  }
};

type Subject = { holdId: string } | { bookingId: string };

const of = (subject: Subject) =>
  'holdId' in subject
    ? eq(guestKeys.holdId, subject.holdId)
    : eq(guestKeys.bookingId, subject.bookingId);

/**
 * The guest's key to a hold or booking: a new one the first time, the same one when a create is
 * retried, and none once its key was revoked (claimed, owned or stopped by the office).
 */
export const issueKey = async (
  tx: Tx,
  orgId: string,
  channelId: string,
  subject: Subject,
): Promise<string | null> => {
  const before = await tx
    .select({
      sealed: guestKeys.sealed,
      revokedAt: guestKeys.revokedAt,
      recoveryCustomerId: guestKeys.recoveryCustomerId,
    })
    .from(guestKeys)
    .where(of(subject));

  const working = before.find((row) => !row.revokedAt && !row.recoveryCustomerId);

  if (working) return unseal(working.sealed);

  if (before.length) return null;

  const key = newGuestKey();

  const [made] = await tx
    .insert(guestKeys)
    .values({ orgId, channelId, ...subject, keyHash: guestKeyHash(key), sealed: sealGuestKey(key) })
    .onConflictDoNothing()
    .returning({ id: guestKeys.id });

  // A create running at the same moment made the key first: answer with that one.
  return made ? key : issueKey(tx, orgId, channelId, subject);
};

/** The working key row for `key`, if `key` is one. */
const working = async (tx: Tx, key: string | null, allowRecovery = false) => {
  const recovery = allowRecovery && RecoveryCode.safeParse(key).success;

  if (!key || (!recovery && !GuestKey.safeParse(key).success)) return undefined;

  const [row] = await tx
    .select({
      id: guestKeys.id,
      channelId: guestKeys.channelId,
      holdId: guestKeys.holdId,
      bookingId: guestKeys.bookingId,
      recoveryCustomerId: guestKeys.recoveryCustomerId,
      recoveryPortalId: guestKeys.recoveryPortalId,
      recoveryLive: sql<boolean>`${guestKeys.recoveryExpiresAt} > clock_timestamp()`,
    })
    .from(guestKeys)
    .where(and(eq(guestKeys.keyHash, guestKeyHash(key)), isNull(guestKeys.revokedAt)));

  return row;
};

/** Whether `key` opens this hold. */
export const opensHold = async (tx: Tx, key: string | null, holdId: string) =>
  (await working(tx, key))?.holdId === holdId;

/** The booking `key` opens, with its channel, while the trip ended under 30 days ago. */
export const bookingOfKey = async (
  tx: Tx,
  key: string | null,
  account?: { customerId: string; portalId: string },
) => {
  const row = await working(tx, key, Boolean(account));
  const bookingId = row?.bookingId;

  if (!bookingId) return undefined;

  if (row.recoveryCustomerId !== null) {
    if (
      !row.recoveryLive ||
      row.recoveryCustomerId !== account?.customerId ||
      row.recoveryPortalId !== account.portalId
    )
      return undefined;

    return { bookingId, channelId: row.channelId, recovery: true };
  }

  const [live] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(
      and(
        eq(bookings.id, bookingId),
        sql`${departures.endDate} + ${KEY_DAYS_AFTER_TRIP}::int >= ${dayIn(await timezoneOf(tx))}::date`,
      ),
    );

  return live ? { bookingId, channelId: row.channelId, recovery: false } : undefined;
};

/** Whether `key` opens this booking now. */
export const opensBooking = async (tx: Tx, key: string | null, bookingId: string) =>
  (await bookingOfKey(tx, key))?.bookingId === bookingId;

/** The hold's key now opens the booking it became too, so the guest keeps the key they hold. */
export const carryToBooking = (tx: Tx, holdId: string, bookingId: string) =>
  tx
    .update(guestKeys)
    .set({ bookingId })
    .where(
      and(eq(guestKeys.holdId, holdId), isNull(guestKeys.revokedAt), isNull(guestKeys.bookingId)),
    );

/** Stops the hold's or booking's working key. */
export const revokeKeys = (
  tx: Tx,
  subject: Subject,
  reason: (typeof GUEST_KEY_ENDS)[number],
  expectedKeyId?: string,
) =>
  tx
    .update(guestKeys)
    .set({ revokedAt: sql`now()`, revokedReason: reason })
    .where(
      and(
        of(subject),
        isNull(guestKeys.revokedAt),
        expectedKeyId ? eq(guestKeys.id, expectedKeyId) : undefined,
      ),
    )
    .returning({ id: guestKeys.id });

/**
 * The office stops a booking's guest key, as when its link reached the wrong person. The guest then
 * signs in, or asks the office. The audit names the booking, never the key.
 */
const revokeGuestKey = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Stop the booking's guest key, as when its link reached the wrong person; writes audit",
  })
  .input(
    z.object({
      id: Id,
      expectedKeyId: Id.optional().meta({
        description: 'Only revoke the access record staff reviewed.',
      }),
    }),
  )
  .output(z.object({ revoked: z.boolean() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const booking = await lockBooking(tx, input.id);

    const revoked =
      (await revokeKeys(tx, { bookingId: booking.id }, 'office', input.expectedKeyId)).length > 0;

    if (revoked) {
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.booking.guest_key_revoked',
        targetType: 'booking',
        targetId: booking.id,
        targetLabel: booking.number,
      });
    }

    return { revoked };
  });

const guestAccess = reads(PERMISSIONS.bookingManage)
  .route({ summary: 'Check staff guest access and recovery status without returning any key' })
  .input(z.object({ id: Id }))
  .output(
    z.object({
      state: z.enum([
        'none',
        'active',
        'expired',
        'revoked',
        'recovery',
        'recovery_expired',
        'owned',
      ]),
      portalId: Id.nullable(),
      keyId: Id.nullable().meta({ description: 'The access record identifier for revocation.' }),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const today = dayIn(await timezoneOf(tx));

    const [row] = await tx
      .select({
        ownerCustomerId: bookings.ownerCustomerId,
        portalId: channels.portalId,
        guestLive: sql<boolean>`${departures.endDate} + ${KEY_DAYS_AFTER_TRIP}::int >= ${today}::date`,
        keyId: guestKeys.id,
        recoveryCustomerId: guestKeys.recoveryCustomerId,
        recoveryLive: sql<boolean>`${guestKeys.recoveryExpiresAt} > clock_timestamp()`,
        hasRevokedGuest: sql<boolean>`exists (
          select 1 from ${guestKeys} as old
          where old.booking_id = ${bookings.id} and old.revoked_at is not null
            and old.recovery_customer_id is null
        )`,
      })
      .from(bookings)
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .leftJoin(channels, and(eq(channels.id, bookings.channelId), eq(channels.active, true)))
      .leftJoin(guestKeys, and(eq(guestKeys.bookingId, bookings.id), isNull(guestKeys.revokedAt)))
      .where(eq(bookings.id, input.id));

    const {
      portalId,
      ownerCustomerId,
      keyId,
      guestLive,
      recoveryCustomerId,
      recoveryLive,
      hasRevokedGuest,
    } = found(row, 'No such booking');

    if (ownerCustomerId) return { portalId, keyId: null, state: 'owned' };

    if (!keyId) return { portalId, keyId, state: hasRevokedGuest ? 'revoked' : 'none' };

    if (recoveryCustomerId)
      return { portalId, keyId, state: recoveryLive ? 'recovery' : 'recovery_expired' };

    return { portalId, keyId, state: guestLive ? 'active' : 'expired' };
  });

export const guestKeyProcedures = { guestAccess, revokeGuestKey };
