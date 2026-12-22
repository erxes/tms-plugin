import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, type AnyColumn, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Day, Id, listQuery, Page, searchSql } from '../shared.ts';
import { DEPARTURE_STATUSES, departures, tours } from '#/db/schema/catalog.ts';

import type { Tx } from '#/db/client.ts';
import { departureInChannel } from '../distribution/allocation.ts';
import { displayTourName } from '../tours/private-content.ts';

export const tourName = sql<string>`(select ${displayTourName} from ${tours} where ${tours.id} = ${departures.tourId})`;

export const DEPARTURE_FILTER = {
  'subject.code': { type: 'text', expr: departures.code },
  'subject.tourName': { type: 'text', expr: tourName },
  'subject.status': { type: 'select', expr: departures.status },
  'subject.startDate': { type: 'date', expr: departures.startDate, dateOnly: true },
  'subject.endDate': { type: 'date', expr: departures.endDate, dateOnly: true },
  'subject.capacity': { type: 'number', expr: departures.capacity },
  'subject.ready': { type: 'boolean', expr: sql`(${departures.readyAt} is not null)` },
  'subject.createdBy': { type: 'member', expr: departures.createdBy },
} satisfies FilterFields;

export const DEPARTURE_SORTABLE = ['name', 'startDate', 'endDate'] as const;

export const DEPARTURE_SORTS = {
  name: departures.code,
  startDate: departures.startDate,
  endDate: departures.endDate,
} satisfies Record<(typeof DEPARTURE_SORTABLE)[number], AnyColumn>;

export const DepartureListInput = Page.extend({
  ...listQuery(DEPARTURE_SORTABLE),
  tourId: Id.optional(),
  channelId: Id.optional().meta({
    description:
      'Show the channel’s departures, seats and effective capacity within shared inventory.',
  }),
  websiteChannelId: Id.optional().meta({
    description: 'Also check online booking for this channel.',
  }),
  status: z.enum(DEPARTURE_STATUSES).optional(),
  startDate: Day.optional(),
  startsFrom: Day.optional().meta({
    description: 'Only departures starting on or after this day.',
  }),
  from: Day.optional(),
  to: Day.optional(),
});

export const DepartureScope = DepartureListInput.pick({
  channelId: true,
  search: true,
  filter: true,
});

/** A saved view scopes the table, calendar marks and next departure alike. */
export const departureScope = (tx: Tx, input: z.infer<typeof DepartureScope>, userId: string) =>
  and(
    departureInChannel(tx, input.channelId),
    searchSql(input.search, departures.code, tourName),
    compileFilter(DEPARTURE_FILTER, input.filter, { me: userId }),
  );
