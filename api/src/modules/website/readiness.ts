import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { channels, tours } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';
import { readsCore } from '#/orpc.ts';
import { sold } from '#/public/catalog.ts';
import { portalIn } from '../distribution/portals.ts';
import { bankTransferFor } from '../settings/bankTransfer.ts';
import { offeredGateways } from '../settings/payments.ts';
import { settingsOf } from '../settings/settings.ts';
import { publishedText } from '../tours/revisions.ts';
import { found, Id } from '../shared.ts';

// What a channel's website still lacks for travellers to book, pay and sign in, so Settings ›
// Website can say so. It only reads: nothing here blocks publishing.

const Readiness = z.object({
  /** Payment accounts travellers on the channel can pay through online. */
  gateways: z.int(),
  /** The channel, or Tours, offers a complete bank account to transfer to. */
  bankTransfer: z.boolean(),
  /**
   * Tours on sale on the channel whose bookings get no cancellation policy: none of their own,
   * and none set for the company.
   */
  toursWithoutPolicy: z.array(z.object({ id: z.string(), name: z.string() })),
  /** The channel's portal in core; null: it has none, and no one can sign in. */
  portalId: z.string().nullable(),
  /** Core answered for the portal; false: the sign-in fields below are unknown. */
  portalAnswered: z.boolean(),
  /** Customers may sign in with an emailed code. */
  emailSignIn: z.boolean(),
  /** Email codes go through a Mail service connection of the portal's; false: Organization email. */
  mailConnection: z.boolean(),
  /** Customers may sign in with their phone. */
  phoneSignIn: z.boolean(),
  /**
   * How a phone proves itself: `text`, core texts a code; `reply`, the customer texts one
   * (verify.mn); `none`, neither is set up, so phone sign-in reaches no one.
   */
  phoneDelivery: z.enum(['text', 'reply', 'none']),
  /** Texts go through an SMS connection the portal chose; false: the organisation's oldest. */
  smsConnection: z.boolean(),
});

const NO_PORTAL = {
  portalAnswered: true,
  emailSignIn: false,
  mailConnection: false,
  phoneSignIn: false,
  phoneDelivery: 'none' as const,
  smsConnection: false,
};

/** How the portal signs customers in, as core keeps it; unknown when core does not answer. */
const signInOf = async (orgId: string, portalId: string | null) => {
  if (!portalId) return NO_PORTAL;

  try {
    const portal = await portalIn(orgId, portalId);

    return {
      portalAnswered: true,
      emailSignIn: portal.emailSignIn,
      mailConnection: Boolean(portal.mailConnectionId),
      phoneSignIn: portal.phoneSignIn,
      phoneDelivery: portal.phoneConnectionId
        ? ('reply' as const)
        : portal.phoneTexts
          ? ('text' as const)
          : ('none' as const),
      smsConnection: Boolean(portal.smsConnectionId),
    };
  } catch (error) {
    logger.warn({ err: error, orgId, portalId }, 'core did not answer for the portal');

    return { ...NO_PORTAL, portalAnswered: false };
  }
};

const readiness = readsCore(PERMISSIONS.channelManage)
  .route({
    summary:
      "Check what a channel's website lacks for travellers: payment methods, cancellation policies and sign-in",
  })
  .input(z.object({ channelId: Id }))
  .output(Readiness)
  .handler(async ({ input: { channelId }, context: { member } }) => {
    const { portalId, bankTransfer, toursWithoutPolicy } = await withOrg(
      member.orgId,
      async (tx) => {
        const [channel] = await tx
          .select({ portalId: channels.portalId })
          .from(channels)
          .where(eq(channels.id, channelId));

        const { defaultCancellationPolicy } = await settingsOf(tx, member.orgId);

        const bare = defaultCancellationPolicy.length
          ? []
          : await tx
              .select({ id: tours.id, name: publishedText('name'), code: tours.code })
              .from(tours)
              .where(
                and(sold(tx, channelId), sql`jsonb_array_length(${tours.cancellationPolicy}) = 0`),
              );

        return {
          portalId: found(channel, 'No such channel').portalId,
          bankTransfer: (await bankTransferFor(tx, channelId)) !== null,
          toursWithoutPolicy: bare.map((tour) => ({ id: tour.id, name: tour.name || tour.code })),
        };
      },
    );

    const [gateways, signIn] = await Promise.all([
      offeredGateways(member.orgId, channelId),
      signInOf(member.orgId, portalId),
    ]);

    return { gateways: gateways.length, bankTransfer, toursWithoutPolicy, portalId, ...signIn };
  });

export { readiness };
