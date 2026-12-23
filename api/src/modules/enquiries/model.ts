import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { displayTourName } from '../tours/private-content.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { channels, tours } from '#/db/schema/catalog.ts';
import { ENQUIRY_STATUSES, enquiries } from '#/db/schema/sales.ts';
import { reads } from '#/orpc.ts';
import { found, Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';

const {
  orgId: _orgId,
  websiteRequestId: _requestId,
  websiteRequestHash: _hash,
  ...columns
} = getTableColumns(enquiries);

export const enquiryColumns = columns;

export const Enquiry = createSelectSchema(enquiries).omit({
  orgId: true,
  websiteRequestId: true,
  websiteRequestHash: true,
});

export type EnquiryRow = z.infer<typeof Enquiry>;

/** The enquiry; `lock` holds it until the transaction ends, so status moves never race. */
export const loadEnquiry = async (tx: Tx, id: string, lock = false) => {
  const query = tx.select(columns).from(enquiries).where(eq(enquiries.id, id));

  return found((await (lock ? query.for('update') : query))[0], 'No such enquiry');
};

/** `E-12`. */
export const enquiryName = (enquiry: Pick<EnquiryRow, 'number' | 'contactName'>) =>
  [`E-${enquiry.number}`, enquiry.contactName].filter(Boolean).join(' · ');

export const ENQUIRY_FILTER = {
  'subject.number': { type: 'number', expr: enquiries.number },
  'subject.status': { type: 'select', expr: enquiries.status },
  'subject.market': { type: 'select', expr: enquiries.market },
  'subject.contactName': { type: 'text', expr: enquiries.contactName },
  'subject.destinations': {
    type: 'text',
    expr: sql`array_to_string(${enquiries.destinations}, ', ')`,
  },
  'subject.travelFrom': { type: 'date', expr: enquiries.travelFrom },
  'subject.assignedTo': { type: 'member', expr: enquiries.assignedTo },
  'subject.customerId': { type: 'text', expr: enquiries.customerId },
  'subject.createdAt': { type: 'date', expr: enquiries.createdAt },
  'subject.createdBy': { type: 'member', expr: enquiries.createdBy },
} satisfies FilterFields;

export const ENQUIRY_SORTABLE = ['number', 'travelFrom', 'status'] as const;

const SORTS = {
  number: enquiries.number,
  travelFrom: enquiries.travelFrom,
  status: enquiries.status,
} satisfies Record<(typeof ENQUIRY_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      'List enquiries, newest first, by number, travel date or status, searched and filtered',
  })
  .input(
    Page.extend({
      ...listQuery(ENQUIRY_SORTABLE),
      status: z.enum(ENQUIRY_STATUSES).optional(),
      channelId: Id.optional(),
      customerId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Enquiry), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      enquiries,
      enquiries.id,
      SORTS,
      input.sort,
      { keys: [enquiries.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(enquiries)
      .where(
        and(
          searchSql(
            input.search,
            enquiries.contactName,
            sql`'E-' || ${enquiries.number}`,
            sql`array_to_string(${enquiries.destinations}, ' ')`,
          ),
          compileFilter(ENQUIRY_FILTER, input.filter, { me: member.userId }),
          input.status ? eq(enquiries.status, input.status) : undefined,
          input.channelId ? eq(enquiries.channelId, input.channelId) : undefined,
          input.customerId ? eq(enquiries.customerId, input.customerId) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      'An enquiry for a tailor-made trip: its customer, travellers, dates, wishes, budget and status',
  })
  .input(z.object({ id: Id }))
  .output(Enquiry.extend({ channelName: z.string().nullable(), tourName: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const [foundRow] = await tx
      .select({ ...columns, channelName: channels.name, tourName: displayTourName })
      .from(enquiries)
      .leftJoin(channels, eq(channels.id, enquiries.channelId))
      .leftJoin(tours, eq(tours.id, enquiries.tourId))
      .where(eq(enquiries.id, input.id));

    return found(foundRow, 'No such enquiry');
  });

export const enquiryReads = { list, get };
