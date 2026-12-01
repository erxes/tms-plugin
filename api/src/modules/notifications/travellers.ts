import { ORPCError } from '@orpc/server';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { portalOfChannel } from '#/modules/distribution/portals.ts';
import {
  ahead,
  amount,
  bookingFacts,
  day,
  departureFacts,
  leftToPay,
  type NoticeEvent,
  owes,
} from './messages.ts';
import type { NoticeKey, NoticeRule } from './notices.ts';

/** A traveller, and the channel they booked on: its portal shows the notification. */
interface Recipient {
  customerId: string;
  channelId: string | null;
}

export interface TravellerMessage {
  recipients: Recipient[];
  title: string;
  body: string;
  entityType: string;
  entityId: string;
  dedupeKey: string;
  /** Where on the portal the traveller acts on it. */
  link?: string;
  data?: Record<string, unknown>;
}

const BATCH = 500;

const Paid = z.object({ paid: z.number().optional() });

export const refused = (error: unknown) => error instanceof ORPCError && error.status === 400;

const TRAVELLING = ['pending', 'on_hold', 'confirmed'] as const;

type Departure = NonNullable<Awaited<ReturnType<typeof departureFacts>>>;

const trip = (departure: Departure) => `${departure.tour} · ${day(departure.startDate)}`;

const travellersOn = async (
  tx: Tx,
  departureId: string,
  statuses: readonly (typeof TRAVELLING)[number][] = TRAVELLING,
) =>
  (
    await tx
      .selectDistinct({ customerId: bookings.customerId, channelId: bookings.channelId })
      .from(bookings)
      .where(
        and(
          eq(bookings.departureId, departureId),
          inArray(bookings.status, statuses),
          isNotNull(bookings.customerId),
        ),
      )
  ).flatMap(({ customerId, channelId }) => (customerId ? [{ customerId, channelId }] : []));

const BOOKING_TITLES: Partial<Record<NoticeKey, (number: string, departure: Departure) => string>> =
  {
    'tms.booking.confirmed': (number) => `Your booking ${number} is confirmed`,
    'tms.booking.cancelled': (number) => `Your booking ${number} is cancelled`,
    'tms.booking.paid': (number) => `Booking ${number} is paid in full`,
    'tms.booking.moved': (number, departure) =>
      `Your booking ${number} moved to ${day(departure.startDate)}`,
    'tms.booking.balance_due': (number) => `Balance due for booking ${number}`,
  };

const bookingMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<TravellerMessage | null> => {
  const title = BOOKING_TITLES[notice];
  const booking = await bookingFacts(tx, event.entityId);

  if (!title || !booking?.customerId) return null;

  const balance =
    notice === 'tms.booking.balance_due'
      ? owes(booking) && (await leftToPay(tx, booking, event.payload))
      : undefined;

  if (balance === false || balance === null) return null;

  const received = Paid.parse(event.payload).paid ?? booking.total;

  const paid =
    notice === 'tms.booking.paid' ? [`${amount(received, booking.currency)} received`] : [];

  return {
    recipients: [{ customerId: booking.customerId, channelId: booking.channelId }],
    title: title(booking.number, booking.departure),
    body: [...paid, ...(balance ? [balance] : []), trip(booking.departure)].join(' · '),
    entityType: `${PLUGIN}.booking`,
    entityId: booking.id,
    dedupeKey: `${notice}:${event.key}`,
  };
};

const rescheduledMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<TravellerMessage | null> => {
  const departure = await departureFacts(tx, event.entityId);

  if (!departure) return null;

  return {
    recipients: await travellersOn(tx, departure.id),
    title: `${departure.tour} now starts ${day(departure.startDate)}`,
    body: trip(departure),
    entityType: `${PLUGIN}.departure`,
    entityId: departure.id,
    dedupeKey: `${notice}:${event.key}`,
  };
};

const startingSoonMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<TravellerMessage | null> => {
  const departure = await departureFacts(tx, event.entityId);

  if (!departure || !ahead(departure)) return null;

  return {
    recipients: await travellersOn(tx, departure.id, ['confirmed']),
    title: `Your trip starts ${day(departure.startDate)}`,
    body: trip(departure),
    entityType: `${PLUGIN}.departure`,
    entityId: departure.id,
    dedupeKey: `${notice}:${event.key}`,
  };
};

const Offered = z.object({
  waitlistId: z.string(),
  channelId: z.string().nullable(),
  seats: z.int(),
  holdId: z.string(),
  expiresAt: z.string(),
});

const offeredMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<TravellerMessage | null> => {
  const departure = await departureFacts(tx, event.entityId);
  const offer = Offered.parse(event.payload);

  const [entry] = await tx
    .select({ customerId: waitlist.customerId, status: waitlist.status })
    .from(waitlist)
    .where(eq(waitlist.id, offer.waitlistId));

  if (!departure || entry?.status !== 'offered') return null;

  return {
    recipients: [{ customerId: entry.customerId, channelId: offer.channelId }],
    title: `${offer.seats === 1 ? 'A seat is' : `${offer.seats} seats are`} free on ${departure.tour}`,
    body: `${trip(departure)} · Confirm before ${offer.expiresAt.slice(0, 16).replace('T', ' ')} UTC`,
    entityType: `${PLUGIN}.departure`,
    entityId: departure.id,
    dedupeKey: `${notice}:${event.key}`,
    link: `/me/waitlist/${offer.waitlistId}`,
    data: { waitlistId: offer.waitlistId, holdId: offer.holdId, expiresAt: offer.expiresAt },
  };
};

export const travellerMessageOf = (tx: Tx, notice: NoticeKey, event: NoticeEvent) => {
  if (notice === 'tms.waitlist.offered') return offeredMessage(tx, notice, event);

  if (notice === 'tms.departure.rescheduled') return rescheduledMessage(tx, notice, event);

  if (notice === 'tms.departure.starting_soon') return startingSoonMessage(tx, notice, event);

  return bookingMessage(tx, notice, event);
};

interface Audience {
  customerIds: string[];
  /** The channel's portal; without one the notification shows on every portal. */
  portalId?: string;
}

const tellAudience = async (
  orgId: string,
  notice: NoticeKey,
  message: Omit<TravellerMessage, 'recipients'> & Audience,
  channels: NoticeRule['travellerChannels'],
) => {
  const { customerIds, ...rest } = message;
  let created = 0;

  const create = async (ids: string[]) =>
    (
      await core.forOrg(orgId).customerNotifications.create({
        ...rest,
        customerIds: ids,
        kind: notice,
        title: rest.title.slice(0, 200),
        channels,
      })
    ).created;

  const oneByOne = async (ids: string[]) => {
    let sent = 0;

    await inOrder(ids, async (id) => {
      sent += await create([id]).catch((error: unknown) => {
        if (!refused(error)) throw error;

        logger.warn({ err: error, orgId, notice, customerId: id }, 'core refused the customer');

        return 0;
      });
    });

    return sent;
  };

  await inOrder(
    Array.from({ length: Math.ceil(customerIds.length / BATCH) }, (_, index) =>
      customerIds.slice(index * BATCH, (index + 1) * BATCH),
    ),
    async (batch) => {
      created += await create(batch).catch((error: unknown) => {
        if (!refused(error) || batch.length === 1) throw error;

        return oneByOne(batch);
      });
    },
  );

  return created;
};

/** Tells each traveller on the portal of the channel they booked on. */
export const tellTravellers = async (
  orgId: string,
  notice: NoticeKey,
  message: TravellerMessage,
  channels: NoticeRule['travellerChannels'],
) => {
  const { recipients, ...rest } = message;
  let created = 0;

  await inOrder(
    Map.groupBy(recipients, (recipient) => recipient.channelId),
    async ([id, group]) => {
      const portalId = id ? await portalOfChannel(orgId, id) : null;
      const customerIds = group.map((recipient) => recipient.customerId);

      created += await tellAudience(
        orgId,
        notice,
        { ...rest, customerIds, ...(portalId && { portalId }) },
        channels,
      );
    },
  );

  return created;
};
