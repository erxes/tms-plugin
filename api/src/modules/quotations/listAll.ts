import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { enquiries, QUOTATION_STATUSES, quotations } from '#/db/schema/sales.ts';
import { reads } from '#/orpc.ts';
import { Id, listQuery, Page, pageOf, searchSql, sortedKeyset } from '../shared.ts';

export const QUOTATION_SORTABLE = ['createdAt', 'validUntil', 'total'] as const;

const SORTS = {
  createdAt: quotations.createdAt,
  validUntil: quotations.validUntil,
  total: quotations.sellingTotal,
};

export const QUOTATION_FILTER = {
  'subject.status': { type: 'select', expr: quotations.status },
  'subject.label': { type: 'text', expr: quotations.label },
  'subject.contactName': { type: 'text', expr: enquiries.contactName },
  'subject.enquiryNumber': { type: 'number', expr: enquiries.number },
  'subject.sellingTotal': { type: 'number', expr: quotations.sellingTotal },
  'subject.validUntil': { type: 'date', expr: quotations.validUntil, dateOnly: true },
  'subject.createdAt': { type: 'date', expr: quotations.createdAt },
} satisfies FilterFields;

const listedColumns = {
  id: quotations.id,
  enquiryId: quotations.enquiryId,
  enquiryNumber: enquiries.number,
  contactName: enquiries.contactName,
  option: quotations.option,
  version: quotations.version,
  label: quotations.label,
  status: quotations.status,
  currency: quotations.currency,
  sellingTotal: quotations.sellingTotal,
  validUntil: quotations.validUntil,
  adults: quotations.adults,
  children: quotations.children,
  infants: quotations.infants,
  issuedAt: quotations.issuedAt,
  createdAt: quotations.createdAt,
};

const Listed = z.object({
  id: z.string(),
  enquiryId: z.string(),
  enquiryNumber: z.int(),
  contactName: z.string(),
  option: z.int(),
  version: z.int(),
  label: z.string(),
  status: z.enum(QUOTATION_STATUSES),
  currency: z.string(),
  sellingTotal: z.int(),
  validUntil: z.string().nullable(),
  adults: z.int(),
  children: z.int(),
  infants: z.int(),
  issuedAt: z.date().nullable(),
  createdAt: z.date(),
});

/**
 * Every enquiry's quotations in one list, newest first: the price and status of each, without its
 * programme or costs, which its enquiry shows.
 */
const listAll = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      "List the organisation's quotations with their enquiry, status, price and validity, newest first, searched, filtered and sorted",
  })
  .input(Page.extend({ ...listQuery(QUOTATION_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      quotations,
      quotations.id,
      SORTS,
      input.sort,
      { keys: [quotations.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select(listedColumns)
      .from(quotations)
      .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
      .where(
        and(
          input.channelId ? eq(enquiries.channelId, input.channelId) : undefined,
          compileFilter(QUOTATION_FILTER, input.filter, { me: member.userId }),
          searchSql(
            input.search,
            enquiries.contactName,
            quotations.label,
            sql`concat('E-', ${enquiries.number})`,
          ),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

export const quotationList = { listAll };
