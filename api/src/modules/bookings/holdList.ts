import { and, eq, gt, lte, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { reads } from '#/orpc.ts';
import { Page, pageOf, searchSql, Short, sortedKeyset } from '../shared.ts';
import { displayTourName } from '../tours/private-content.ts';
import { Hold, holdColumns, shown } from './holds.ts';

/** Live keeps seats now; lapsed ran out before anyone booked or released it. */
export const HOLD_STATES = ['live', 'lapsed', 'confirmed', 'released'] as const;

const stateWhere = (state: (typeof HOLD_STATES)[number]): SQL | undefined => {
  const now = new Date();

  if (state === 'live') return and(eq(holds.status, 'active'), gt(holds.expiresAt, now));

  if (state === 'lapsed') return and(eq(holds.status, 'active'), lte(holds.expiresAt, now));

  return eq(holds.status, state);
};

const Listed = Hold.extend({
  departureCode: z.string(),
  startDate: z.string(),
  tourName: z.string(),
  channelName: z.string().nullable(),
  bookingId: z.string().nullable(),
  bookingNumber: z.string().nullable(),
  waitlistId: z.string().nullable(),
});

/**
 * Every departure's seat holds in one list, newest first, with what keeps them: a booking being
 * made, a waitlist offer or a sales channel's cart. Live holds unless a state is asked.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's seat holds with their departure and the booking, waitlist offer or channel keeping them, newest first, live unless a state is asked, searched",
  })
  .input(Page.extend({ state: z.enum(HOLD_STATES).default('live'), search: Short.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const page = sortedKeyset(
      holds,
      holds.id,
      {},
      undefined,
      { keys: [holds.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select({
        ...holdColumns,
        departureCode: departures.code,
        startDate: departures.startDate,
        tourName: displayTourName,
        channelName: channels.name,
        bookingId: bookings.id,
        bookingNumber: bookings.number,
        waitlistId: waitlist.id,
      })
      .from(holds)
      .innerJoin(departures, eq(departures.id, holds.departureId))
      .innerJoin(tours, eq(tours.id, departures.tourId))
      .leftJoin(channels, eq(channels.id, holds.channelId))
      .leftJoin(bookings, eq(bookings.holdId, holds.id))
      .leftJoin(waitlist, eq(waitlist.holdId, holds.id))
      .where(
        and(
          stateWhere(input.state),
          searchSql(input.search, departures.code, tours.name, bookings.number, channels.name),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const { items, nextCursor } = pageOf(rows, input.limit);

    return {
      items: items.map(shown),
      nextCursor,
    };
  });

export const holdList = { listAll };
