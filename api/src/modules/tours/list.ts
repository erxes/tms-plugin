import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { TOUR_KINDS, TOUR_STATUSES, tours } from '#/db/schema/catalog.ts';
import { reads } from '#/orpc.ts';
import { listedOn } from '../distribution/allocation.ts';
import { Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';
import { displayTourName, tourListIdentity } from './private-content.ts';
import { Tour, tourColumns } from './tours.ts';

export const TOUR_FILTER = {
  'subject.name': { type: 'text', expr: displayTourName },
  'subject.code': { type: 'text', expr: tours.code },
  'subject.status': { type: 'select', expr: tours.status },
  'subject.market': { type: 'select', expr: tours.market },
  'subject.scheduling': { type: 'select', expr: tours.scheduling },
  'subject.pricingMode': { type: 'select', expr: tours.pricingMode },
  'subject.destination': { type: 'text', expr: tourListIdentity.destination },
  'subject.category': { type: 'text', expr: tourListIdentity.category },
  'subject.durationDays': { type: 'number', expr: tours.durationDays },
  'subject.currency': { type: 'text', expr: tours.currency },
  'subject.createdAt': { type: 'date', expr: tours.createdAt },
  'subject.createdBy': { type: 'member', expr: tours.createdBy },
} satisfies FilterFields;

export const TOUR_SORTABLE = ['name', 'code', 'days'] as const;

const TOUR_SORTS = {
  name: displayTourName,
  code: tours.code,
  days: tours.durationDays,
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      'List tours, newest first, by name, code or days, searched, filtered, by status and by the channel that sells them; catalogue products unless `kind` asks for private trips',
  })
  .input(
    Page.extend({
      ...listQuery(TOUR_SORTABLE),
      status: z.enum(TOUR_STATUSES).optional(),
      /** The catalogue's products unless asked: private trips belong to their quotations. */
      kind: z.enum(TOUR_KINDS).default('product'),
      channelId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Tour), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      tours,
      tours.id,
      TOUR_SORTS,
      input.sort,
      { keys: [tours.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select({ ...tourColumns, ...tourListIdentity })
      .from(tours)
      .where(
        and(
          searchSql(input.search, displayTourName, tours.code),
          compileFilter(TOUR_FILTER, input.filter, { me: member.userId }),
          input.status ? eq(tours.status, input.status) : undefined,
          eq(tours.kind, input.kind),
          input.channelId ? listedOn(tx, input.channelId) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

export const tourList = { list };
