import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { amount, bookingFacts, day, departureFacts, type NoticeEvent } from './messages.ts';
import type { NoticeKey, NoticeRule } from './notices.ts';

export interface TravellerMessage {
  customerIds: string[];
  title: string;
  body: string;
  entityType: string;
  entityId: string;
  dedupeKey: string;
}

const BATCH = 500;

const TRAVELLING = ['pending', 'on_hold', 'confirmed'] as const;

type Departure = NonNullable<Awaited<ReturnType<typeof departureFacts>>>;

const trip = (departure: Departure) => `${departure.tour} · ${day(departure.startDate)}`;

const travellersOn = async (tx: Tx, departureId: string) =>
  (
    await tx
      .selectDistinct({ customerId: bookings.customerId })
      .from(bookings)
      .where(
        and(
          eq(bookings.departureId, departureId),
          inArray(bookings.status, TRAVELLING),
          isNotNull(bookings.customerId),
        ),
      )
  ).flatMap((row) => (row.customerId ? [row.customerId] : []));

const BOOKING_TITLES: Partial<Record<NoticeKey, (number: string, departure: Departure) => string>> =
  {
    'tms.booking.confirmed': (number) => `Your booking ${number} is confirmed`,
    'tms.booking.cancelled': (number) => `Your booking ${number} is cancelled`,
    'tms.booking.paid': (number) => `Booking ${number} is paid in full`,
    'tms.booking.moved': (number, departure) =>
      `Your booking ${number} moved to ${day(departure.startDate)}`,
  };

const bookingMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
): Promise<TravellerMessage | null> => {
  const title = BOOKING_TITLES[notice];
  const booking = await bookingFacts(tx, event.entityId);

  if (!title || !booking?.customerId) return null;

  const paid =
    notice === 'tms.booking.paid' ? [`${amount(booking.total, booking.currency)} received`] : [];

  return {
    customerIds: [booking.customerId],
    title: title(booking.number, booking.departure),
    body: [...paid, trip(booking.departure)].join(' · '),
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
    customerIds: await travellersOn(tx, departure.id),
    title: `${departure.tour} now starts ${day(departure.startDate)}`,
    body: trip(departure),
    entityType: `${PLUGIN}.departure`,
    entityId: departure.id,
    dedupeKey: `${notice}:${event.key}`,
  };
};

export const travellerMessageOf = (tx: Tx, notice: NoticeKey, event: NoticeEvent) =>
  notice === 'tms.departure.rescheduled'
    ? rescheduledMessage(tx, notice, event)
    : bookingMessage(tx, notice, event);

export const tellTravellers = async (
  orgId: string,
  notice: NoticeKey,
  message: TravellerMessage,
  channels: NoticeRule['travellerChannels'],
) => {
  const { customerIds, ...rest } = message;
  let created = 0;

  await inOrder(
    Array.from({ length: Math.ceil(customerIds.length / BATCH) }, (_, index) =>
      customerIds.slice(index * BATCH, (index + 1) * BATCH),
    ),
    async (batch) => {
      const sent = await core.forOrg(orgId).customerNotifications.create({
        ...rest,
        customerIds: batch,
        kind: notice,
        title: rest.title.slice(0, 200),
        channels,
      });

      created += sent.created;
    },
  );

  return created;
};
