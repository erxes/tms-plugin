import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import type { Tx } from '#/db/client.ts';
import { reads } from '#/orpc.ts';
import { found, Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';
import { displayTourName } from '../tours/private-content.ts';
import { entriesWhere, WaitlistEntry } from './model.ts';

const Listed = WaitlistEntry.extend({
  customerName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
  tourName: z.string(),
});

const customerName = sql<string>`trim(concat(${customers.firstName}, ' ', ${customers.lastName}))`;

export const WAITLIST_FILTER = {
  'subject.status': { type: 'select', expr: waitlist.status },
  'subject.customerName': { type: 'text', expr: customerName },
  'subject.departureCode': { type: 'text', expr: departures.code },
  'subject.tourName': { type: 'text', expr: tours.name },
  'subject.startDate': { type: 'date', expr: departures.startDate, dateOnly: true },
  'subject.seats': { type: 'number', expr: waitlist.seats },
  'subject.createdAt': { type: 'date', expr: waitlist.createdAt },
} satisfies FilterFields;

export const WAITLIST_SORTABLE = ['createdAt', 'startDate', 'seats'] as const;

const SORTS = {
  createdAt: waitlist.createdAt,
  startDate: departures.startDate,
  seats: waitlist.seats,
};

/** Entries with their traveller, departure and place in line, where `where` says, newest first. */
const listedWhere = (tx: Tx, where: SQL | undefined) =>
  tx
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
    .where(where);

/** The rows with each entry's own fields and place in line. */
const withEntries = async <T extends { id: string }>(tx: Tx, rows: T[]) => {
  const entries = new Map(
    (
      await entriesWhere(
        tx,
        inArray(
          waitlist.id,
          rows.map((row) => row.id),
        ),
      )
    ).map((entry) => [entry.id, entry]),
  );

  return rows.flatMap((row) => {
    const entry = entries.get(row.id);

    return entry ? [{ ...entry, ...row }] : [];
  });
};

/**
 * Every departure's waitlist in one list, newest first, with the traveller, the departure and
 * their place in line.
 */
const listAll = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "List the organisation's waitlist entries with traveller, departure and place in line, newest first, searched, filtered and sorted",
  })
  .input(Page.extend({ ...listQuery(WAITLIST_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      waitlist,
      waitlist.id,
      SORTS,
      input.sort,
      { keys: [waitlist.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await listedWhere(
      tx,
      and(
        input.channelId ? eq(waitlist.channelId, input.channelId) : undefined,
        compileFilter(WAITLIST_FILTER, input.filter, { me: member.userId }),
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

    return { items: await withEntries(tx, items), nextCursor };
  });

const get = reads(PERMISSIONS.bookingView)
  .route({
    summary: 'Get one waitlist entry with its traveller, departure and place in line',
  })
  .input(z.object({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found(
      (await withEntries(tx, await listedWhere(tx, eq(waitlist.id, input.id))))[0],
      'No such waitlist entry',
    ),
  );

export const waitlistList = { listAll, get };
