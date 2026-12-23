import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { reads } from '#/orpc.ts';
import type { Tx } from '#/db/client.ts';
import { found, Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';
import { displayTourName } from '../tours/private-content.ts';
import { Hold, holdColumns, shown } from './holds.ts';

/** Live keeps seats now; lapsed ran out before anyone booked or released it. */
export const HOLD_STATES = ['live', 'lapsed', 'confirmed', 'released'] as const;

const stateOf = sql<(typeof HOLD_STATES)[number]>`case
  when ${holds.status} <> 'active' then ${holds.status}
  when ${holds.expiresAt} > now() then 'live'
  else 'lapsed' end`;

export const HOLD_FILTER = {
  'subject.state': { type: 'select', expr: stateOf },
  'subject.departureCode': { type: 'text', expr: departures.code },
  'subject.tourName': { type: 'text', expr: tours.name },
  'subject.bookingNumber': { type: 'text', expr: bookings.number },
  'subject.seats': { type: 'number', expr: holds.seats },
  'subject.expiresAt': { type: 'date', expr: holds.expiresAt },
  'subject.createdAt': { type: 'date', expr: holds.createdAt },
  'subject.createdBy': { type: 'member', expr: holds.createdBy },
} satisfies FilterFields;

export const HOLD_SORTABLE = ['createdAt', 'expiresAt', 'seats'] as const;

const SORTS = {
  createdAt: holds.createdAt,
  expiresAt: holds.expiresAt,
  seats: holds.seats,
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

/** Holds with their departure, tour and what keeps them, where `where` says, newest first. */
const heldWhere = (tx: Tx, where: SQL | undefined) =>
  tx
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
    .where(where);

/**
 * Every departure's seat holds in one list, newest first, with what keeps them: a booking being
 * made, a waitlist offer or a sales channel's cart.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's seat holds with their departure and the booking, waitlist offer or channel keeping them, newest first, searched, filtered and sorted",
  })
  .input(Page.extend({ ...listQuery(HOLD_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      holds,
      holds.id,
      SORTS,
      input.sort,
      { keys: [holds.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await heldWhere(
      tx,
      and(
        input.channelId ? eq(holds.channelId, input.channelId) : undefined,
        compileFilter(HOLD_FILTER, input.filter, { me: member.userId }),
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

const get = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      'Get one seat hold with its departure, whether it is still live, and the booking, waitlist offer or channel keeping it',
  })
  .input(z.object({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    shown(found((await heldWhere(tx, eq(holds.id, input.id)))[0], 'No such hold')),
  );

export const holdList = { listAll, get };
