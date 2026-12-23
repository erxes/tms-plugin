import { and, count, eq, gt, gte, lte, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { cancellationRequests } from '#/db/schema/requests.ts';
import { enquiries } from '#/db/schema/sales.ts';
import { addDays, dayIn } from '#/lib/days.ts';
import { reads } from '#/orpc.ts';
import { overdueAmount, pastDues } from '../bookings/schedule.ts';
import { departureInChannel, seatsForView } from '../distribution/allocation.ts';
import { Id } from '../shared.ts';
import { timezoneOf } from '../settings/settings.ts';

/** The days ahead whose departures count, as the operations dashboard looks ahead. */
const DAYS_AHEAD = 30;

/** At most this many free seats is "few". */
const FEW_SEATS = 3;

const countOf = async (rows: Promise<{ value: number }[]>) => (await rows)[0]?.value ?? 0;

/** Departures leaving in the next days that sell no more seats, or only a few. */
const seatsLeft = async (tx: Tx, channelId?: string) => {
  const today = dayIn(await timezoneOf(tx));

  const upcoming = await tx
    .select({ id: departures.id, capacity: departures.capacity })
    .from(departures)
    .where(
      and(
        departureInChannel(tx, channelId),
        gte(departures.startDate, today),
        lte(departures.startDate, addDays(today, DAYS_AHEAD - 1)),
        notInArray(departures.status, ['cancelled', 'completed']),
      ),
    );

  const seats = await seatsForView(tx, upcoming, channelId);
  const free = seats.map((row) => row.availableSeats);

  return {
    soldOut: free.filter((left) => left <= 0).length,
    fewSeats: free.filter((left) => left > 0 && left <= FEW_SEATS).length,
  };
};

/**
 * What the office should act on now, each figure the list behind it shows: bookings behind on
 * payments, travellers waiting on a cancellation decision, quotations waiting on the customer and
 * departures of the next 30 days running out of seats. A figure the member may not see is null.
 */
export const attention = reads(PERMISSIONS.view)
  .route({
    summary:
      'Count overdue bookings, pending cancellation requests, quoted enquiries and departures of the next 30 days sold out or with few seats',
  })
  .input(z.object({ channelId: Id.optional() }))
  .output(
    z.object({
      overduePayments: z.int().nullable(),
      cancellationRequests: z.int().nullable(),
      quotedEnquiries: z.int().nullable(),
      soldOut: z.int(),
      fewSeats: z.int(),
    }),
  )
  .handler(async ({ input: { channelId }, context: { tx, member } }) => {
    const scope = channelId ? eq(bookings.channelId, channelId) : undefined;
    const bookingsShown = member.can(PERMISSIONS.bookingView);

    return {
      overduePayments: bookingsShown
        ? await countOf(
            tx
              .select({ value: count() })
              .from(bookings)
              .leftJoin(pastDues, eq(pastDues.bookingId, bookings.id))
              .where(and(gt(overdueAmount, 0), scope)),
          )
        : null,
      cancellationRequests: bookingsShown
        ? await countOf(
            tx
              .select({ value: count() })
              .from(cancellationRequests)
              .innerJoin(bookings, eq(bookings.id, cancellationRequests.bookingId))
              .where(and(eq(cancellationRequests.status, 'pending'), scope)),
          )
        : null,
      quotedEnquiries: member.can(PERMISSIONS.enquiryView)
        ? await countOf(
            tx
              .select({ value: count() })
              .from(enquiries)
              .where(
                and(
                  eq(enquiries.status, 'quoted'),
                  channelId ? eq(enquiries.channelId, channelId) : undefined,
                ),
              ),
          )
        : null,
      ...(await seatsLeft(tx, channelId)),
    };
  });
