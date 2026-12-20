import { forPeople } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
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

/** Keep the verified portal attached to the channel for the rest of the booking transaction. */
export const activePortalForRecovery = async (tx: Tx, channelId: string) => {
  const [channel] = await tx
    .select({ portalId: channels.portalId })
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.active, true)))
    .for('share');

  return channel?.portalId;
};

const issueRecovery = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary: 'Issue a recovery code after staff verify the traveller and their account',
    spec: forPeople,
  })
  .input(
    z.object({
      id: Id,
      customerId: Id,
      expectedPortalId: Id.optional().meta({
        description: 'The portal where staff verified the customer account.',
      }),
      verified: z.literal(true),
      verificationReference: Short.min(1),
    }),
  )
  .output(z.object({ code: RecoveryCode, expiresAt: z.date() }))
  .handler(async ({ input, context: { member } }) => {
    const { id, customerId, expectedPortalId, verificationReference } = input;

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

      const portalId = await activePortalForRecovery(tx, channelId);

      if (!portalId) throw conflict('The booking channel has no active portal');

      if (expectedPortalId && expectedPortalId !== portalId)
        throw conflict('The booking portal changed. Reopen recovery and verify the account again.');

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
