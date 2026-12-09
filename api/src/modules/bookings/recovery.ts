import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { channels } from '#/db/schema/catalog.ts';
import { guestKeys } from '#/db/schema/guestKeys.ts';
import { callsCore } from '#/orpc.ts';
import { conflict, Id, Short } from '../shared.ts';
import {
  guestKeyHash,
  newRecoveryCode,
  RecoveryCode,
  revokeKeys,
  sealGuestKey,
} from './guestKeys.ts';
import { lockBooking } from './model.ts';

const issueRecovery = callsCore(PERMISSIONS.bookingManage)
  .route({ summary: 'Issue a recovery code after staff verify the traveller and their account' })
  .input(
    z.object({
      id: Id,
      customerId: Id,
      verified: z.literal(true),
      verificationReference: Short.min(1),
    }),
  )
  .output(z.object({ code: RecoveryCode, expiresAt: z.date() }))
  .handler(async ({ input, context: { member } }) => {
    const { id, customerId, verificationReference } = input;

    await core
      .forOrg(member.orgId)
      .customers.get({ id: customerId })
      .catch(passCoreError('customers'));

    return withOrg(member.orgId, async (tx) => {
      const booking = await lockBooking(tx, id);

      if (booking.ownerCustomerId) {
        throw conflict('This booking already has an online owner');
      }

      const channelId = booking.channelId;

      if (!channelId) throw conflict('This booking has no sales channel');

      const [channel] = await tx
        .select({ portalId: channels.portalId })
        .from(channels)
        .where(and(eq(channels.id, channelId), eq(channels.active, true)))
        .for('share');

      const portalId = channel?.portalId;

      if (!portalId) throw conflict('The booking channel has no active portal');

      const [existing] = await tx
        .select({ recoveryCustomerId: guestKeys.recoveryCustomerId })
        .from(guestKeys)
        .where(and(eq(guestKeys.bookingId, id), isNull(guestKeys.revokedAt)));

      if (existing && existing.recoveryCustomerId !== customerId) {
        throw conflict('Revoke the existing booking key before issuing recovery');
      }

      if (existing) await revokeKeys(tx, { bookingId: id }, 'office');

      const code = newRecoveryCode();
      const expiresAt = new Date(Date.now() + 30 * 60_000);

      await tx.insert(guestKeys).values({
        orgId: member.orgId,
        channelId,
        bookingId: id,
        keyHash: guestKeyHash(code),
        // Recovery codes are shown once. Keep only the hash, even for an application rollback.
        sealed: sealGuestKey(''),
        recoveryCustomerId: customerId,
        recoveryPortalId: portalId,
        recoveryExpiresAt: expiresAt,
      });

      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.booking.recovery_issued',
        targetType: 'booking',
        targetId: id,
        targetLabel: booking.number,
        metadata: { customerId, channelId, portalId, verificationReference },
      });

      return { code, expiresAt };
    });
  });

export const recoveryProcedures = { issueRecovery };
