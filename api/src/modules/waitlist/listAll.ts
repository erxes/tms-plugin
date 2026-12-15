import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { WAITLIST_STATUSES, waitlist } from '#/db/schema/waitlist.ts';
import { reads } from '#/orpc.ts';
import { Page, pageOf, searchSql, Short, sortedKeyset } from '../shared.ts';
import { displayTourName } from '../tours/private-content.ts';
import { entriesWhere, IN_LINE, WaitlistEntry } from './model.ts';

const Listed = WaitlistEntry.extend({
  customerName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
  tourName: z.string(),
});

const customerName = sql<string>`trim(concat(${customers.firstName}, ' ', ${customers.lastName}))`;

/**
 * Every departure's waitlist in one list, newest first, with the traveller, the departure and
 * their place in line: the travellers still in line unless a status is asked.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's waitlist entries with traveller, departure and place in line, newest first, in line unless a status is asked, searched",
  })
  .input(Page.extend({ status: z.enum(WAITLIST_STATUSES).optional(), search: Short.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const page = sortedKeyset(
      waitlist,
      waitlist.id,
      {},
      undefined,
      { keys: [waitlist.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select({
        id: waitlist.id,
        customerName,
        departureCode: departures.code,
        startDate: departures.startDate,
        tourName: displayTourName,
      })
      .from(waitlist)
      .innerJoin(departures, eq(departures.id, waitlist.departureId))
      .innerJoin(tours, eq(tours.id, departures.tourId))
      .leftJoin(customers, eq(customers.customerId, waitlist.customerId))
      .where(
        and(
          input.status ? eq(waitlist.status, input.status) : inArray(waitlist.status, [...IN_LINE]),
          searchSql(
            input.search,
            customerName,
            customers.phone,
            customers.email,
            departures.code,
            tours.name,
          ),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const { items, nextCursor } = pageOf(rows, input.limit);

    const entries = new Map(
      (
        await entriesWhere(
          tx,
          inArray(
            waitlist.id,
            items.map((row) => row.id),
          ),
        )
      ).map((entry) => [entry.id, entry]),
    );

    return {
      items: items.flatMap((row) => {
        const entry = entries.get(row.id);

        return entry ? [{ ...entry, ...row }] : [];
      }),
      nextCursor,
    };
  });

export const waitlistList = { listAll };
