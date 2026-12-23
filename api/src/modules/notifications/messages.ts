import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { bookings, CANCELLABLE_STATUSES } from '#/db/schema/bookings.ts';
import { owedBy } from '../bookings/schedule.ts';
import { seatsOf } from '../departures/capacity.ts';
import type { NoticeKey } from './notices.ts';
import { soldAs } from '../bookings/soldAs.ts';
import { publishedText } from '../tours/revisions.ts';
import type { NoticeWords, Words } from './words.ts';

export const NoticeEvent = z.object({
  key: z.string().min(1),
  type: z.string(),
  entityId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  actorUserId: z.string().nullable(),
});

export type NoticeEvent = z.infer<typeof NoticeEvent>;

export interface Message {
  title: string;
  body?: string;
  path: string;
  dedupeKey: string;
  departureId: string;
  bookingId?: string;
}

const Facts = z.object({
  departureId: z.string().optional(),
  toDepartureId: z.string().optional(),
  reason: z.string().optional(),
  rescheduled: z.boolean().optional(),
  title: z.string().optional(),
  category: z.string().optional(),
  actual: z.number().optional(),
  assigneeUserId: z.string().nullable().optional(),
  userId: z.string().nullable().optional(),
  dueDate: z.string().optional(),
  overdue: z.boolean().optional(),
});

export const departureFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: departures.id,
      code: departures.code,
      startDate: departures.startDate,
      capacity: departures.capacity,
      minParticipants: departures.minParticipants,
      status: departures.status,
      // As the public reads it: staff's unpublished changes don't reach travellers.
      tour: publishedText('name'),
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .where(eq(departures.id, id));

  return row;
};

export const bookingFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: bookings.id,
      number: bookings.number,
      departureId: bookings.departureId,
      total: bookings.totalAmount,
      currency: bookings.currency,
      channelId: bookings.channelId,
      customerId: bookings.customerId,
      status: bookings.status,
      paid: bookings.paidAmount,
      refunded: bookings.refundedAmount,
      tour: soldAs.name,
    })
    .from(bookings)
    .innerJoin(tours, eq(tours.id, bookings.tourId))
    .leftJoin(soldAs.revisions, soldAs.match)
    .where(eq(bookings.id, id));

  if (!row) return undefined;

  const { tour, ...booking } = row;
  const departure = await departureFacts(tx, booking.departureId);

  // A booking's messages name the tour as it was sold.
  return departure && { ...booking, departure: { ...departure, tour } };
};

type Departure = NonNullable<Awaited<ReturnType<typeof departureFacts>>>;

type Booking = NonNullable<Awaited<ReturnType<typeof bookingFacts>>>;

export const AHEAD = ['open', 'closed'] as const;

export const ahead = (departure: Departure) => AHEAD.some((status) => status === departure.status);

export const owes = (booking: Booking) =>
  CANCELLABLE_STATUSES.some((status) => status === booking.status) &&
  booking.paid < booking.total &&
  ahead(booking.departure);

/**
 * What is left to pay of the payments due by the reminder's due date, or null once they are paid:
 * `MNT 300,000.00 left to pay by Dec 12`, or overdue once the day has passed.
 */
export const leftToPay = async (
  tx: Tx,
  booking: Booking,
  payload: Record<string, unknown>,
  words: NoticeWords,
) => {
  const { dueDate, overdue } = Facts.parse(payload);

  if (!dueDate) return null;

  const owed = await owedBy(tx, { id: booking.id, paid: booking.paid - booking.refunded }, dueDate);

  return owed > 0
    ? words.say(overdue ? 'overdue' : 'leftToPay', {
        amount: words.amount(owed, booking.currency),
        date: words.day(dueDate),
      })
    : null;
};

const trip = (departure: Departure, words: NoticeWords) =>
  `${departure.tour} · ${departure.code} · ${words.day(departure.startDate)}`;

const BOOKING_TITLES: Partial<Record<NoticeKey, Words>> = {
  'tms.booking.created': 'newBooking',
  'tms.booking.confirmed': 'bookingConfirmed',
  'tms.booking.cancelled': 'bookingCancelled',
  'tms.booking.paid': 'bookingPaid',
  'tms.booking.moved': 'bookingMoved',
  'tms.booking.balance_due': 'balanceDue',
};

const bookingMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
  words: NoticeWords,
): Promise<Message | null> => {
  const title = BOOKING_TITLES[notice];
  const booking = await bookingFacts(tx, event.entityId);

  if (!title || !booking) return null;

  if (notice === 'tms.booking.cancelled' && booking.departure.status === 'cancelled') return null;

  const facts = Facts.parse(event.payload);
  const details = [trip(booking.departure, words)];

  if (notice === 'tms.booking.created') {
    details.push(words.amount(booking.total, booking.currency));
    details.push(words.say(booking.channelId ? 'fromChannel' : 'byStaff'));
  }

  if (notice === 'tms.booking.cancelled' && facts.reason) details.push(facts.reason);

  if (notice === 'tms.booking.balance_due') {
    const left = owes(booking) && (await leftToPay(tx, booking, event.payload, words));

    if (!left) return null;

    details.push(left);
  }

  return {
    title: words.say(title, { number: booking.number }),
    body: details.join(' · '),
    path: `bookings/${booking.id}`,
    dedupeKey: `${notice}:${event.key}`,
    departureId: booking.departureId,
    bookingId: booking.id,
  };
};

const seatsMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
  words: NoticeWords,
): Promise<Message | null> => {
  const facts = Facts.parse(event.payload);
  const id = facts.toDepartureId ?? facts.departureId;
  const departure = id ? await departureFacts(tx, id) : undefined;

  if (!departure) return null;

  const seats = await seatsOf(tx, departure.id);
  const left = Math.max(departure.capacity - seats.confirmed, 0);
  const few = Math.max(2, Math.ceil(departure.capacity / 10));

  if (notice === 'tms.departure.sold_out' ? left > 0 : left === 0 || left > few) return null;

  return {
    title: words.say(
      notice === 'tms.departure.sold_out' ? 'soldOut' : left === 1 ? 'almostFullOne' : 'almostFull',
      { code: departure.code, left },
    ),
    body: trip(departure, words),
    path: `departures/${departure.id}`,
    dedupeKey: `${notice}:${departure.id}:${departure.capacity}`,
    departureId: departure.id,
  };
};

const departureMessage = async (
  tx: Tx,
  notice: NoticeKey,
  event: NoticeEvent,
  words: NoticeWords,
): Promise<Message | null> => {
  const facts = Facts.parse(event.payload);
  const departure = await departureFacts(tx, facts.departureId ?? event.entityId);

  if (!departure) return null;

  const { code } = departure;
  const date = words.day(departure.startDate);

  const base = {
    body: trip(departure, words),
    path: `departures/${departure.id}`,
    dedupeKey: `${notice}:${event.key}`,
    departureId: departure.id,
  };

  switch (notice) {
    case 'tms.departure.rescheduled':
      return facts.rescheduled
        ? { ...base, title: words.say('departureRescheduled', { code, date }) }
        : null;
    case 'tms.departure.cancelled':
      return {
        ...base,
        title: words.say('departureCancelled', { code }),
        body: [trip(departure, words), facts.reason].filter(Boolean).join(' · '),
      };
    case 'tms.task.assigned':
      return facts.assigneeUserId && facts.title
        ? { ...base, title: words.say('taskAssigned', { task: facts.title }) }
        : null;
    case 'tms.resource.assigned':
      return facts.userId ? { ...base, title: words.say('resourceAssigned', { code }) } : null;
    case 'tms.cost.actual_recorded':
      return { ...base, title: words.say('costToApprove', { code }) };
    case 'tms.departure.starting_soon':
      return ahead(departure)
        ? { ...base, title: words.say('departureStarts', { code, date }) }
        : null;
    case 'tms.departure.below_minimum': {
      const { confirmed } = await seatsOf(tx, departure.id);

      return ahead(departure) && confirmed < departure.minParticipants
        ? {
            ...base,
            title: words.say('belowMinimum', {
              code,
              confirmed,
              minimum: departure.minParticipants,
            }),
          }
        : null;
    }

    default:
      return null;
  }
};

/** The team's notification for this notice, in the organisation's words, or null when it has none. */
export const messageOf = (tx: Tx, notice: NoticeKey, event: NoticeEvent, words: NoticeWords) => {
  if (notice.startsWith('tms.booking.')) return bookingMessage(tx, notice, event, words);

  if (notice === 'tms.departure.almost_full' || notice === 'tms.departure.sold_out') {
    return seatsMessage(tx, notice, event, words);
  }

  return departureMessage(tx, notice, event, words);
};
