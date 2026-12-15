import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { enquiries, QUOTATION_STATUSES, quotations } from '#/db/schema/sales.ts';
import { reads } from '#/orpc.ts';
import { Direction, Page, pageOf, searchSql, Short, sortedKeyset } from '../shared.ts';

export const QUOTATION_SORTABLE = ['createdAt', 'validUntil', 'total'] as const;

const SORTS = {
  createdAt: quotations.createdAt,
  validUntil: quotations.validUntil,
  total: quotations.sellingTotal,
};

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
 * programme or costs, which its enquiry shows. A version another replaced is left out unless asked.
 */
const listAll = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      "List the organisation's quotations with their enquiry, status, price and validity, newest first, by status or searched",
  })
  .input(
    Page.extend({
      status: z.enum(QUOTATION_STATUSES).optional(),
      search: Short.optional(),
      sort: z.object({ by: z.enum(QUOTATION_SORTABLE), direction: Direction }).optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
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
          input.status ? eq(quotations.status, input.status) : ne(quotations.status, 'superseded'),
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
