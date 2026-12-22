import type { FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Day, Id, listQuery, Page } from '../shared.ts';
import { DEPARTURE_STATUSES, departures, tours } from '#/db/schema/catalog.ts';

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
  from: Day.optional(),
  to: Day.optional(),
});
