import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { type QuotationDay, quotationLines, quotations } from '#/db/schema/sales.ts';
import { reads } from '#/orpc.ts';
import { found, Id } from '../shared.ts';
import { EditedDay } from '../tours/daySchema.ts';
import { averageOf, marginPercent } from './money.ts';
import { infantsTakeSeatsOf } from '../settings/settings.ts';
import { bookingColumns } from '../bookings/model.ts';

const { orgId: _orgId, ...columns } = getTableColumns(quotations);

const {
  orgId: _lineOrg,
  createdAt: _lineCreated,
  updatedAt: _lineUpdated,
  ...lineColumns
} = getTableColumns(quotationLines);

export const quotationColumns = columns;

export const quotationLineColumns = lineColumns;

export type QuotationRow = Omit<typeof quotations.$inferSelect, 'orgId'>;

const QuotationLine = createSelectSchema(quotationLines)
  .omit({ orgId: true, createdAt: true, updatedAt: true })
  .extend({ supplierName: z.string().nullable() });

/**
 * A quotation version as members see it: its days in the itinerary editor's shape, and its costs
 * and margin only for a member who prepares quotations or may see costs.
 */
export const Quotation = createSelectSchema(quotations)
  .omit({ orgId: true, days: true, costTotal: true })
  .extend({
    days: z.array(
      EditedDay.omit({
        translations: true,
        imageIds: true,
        meetingPoint: true,
        meetingTime: true,
        preparation: true,
        safety: true,
        optionalActivities: true,
      }),
    ),
    lines: z.array(QuotationLine),
    costTotal: z.int().nullable(),
    marginPercent: z.string().nullable(),
    costsHidden: z.boolean(),
    /** Lines in another currency still waiting for their rate into the selling currency. */
    missingRates: z.int(),
    /** Adults, children and infants together, and how many of them take a seat. */
    travellers: z.int(),
    seats: z.int(),
    /** The total over every traveller: an average, not an individual price. */
    averagePerTraveller: z.int(),
    /** The booking made from it, once an accepted quotation is booked. */
    bookingId: z.string().nullable(),
  });

export const maySeeCosts = (member: PluginMember) =>
  member.can(PERMISSIONS.costView) || member.can(PERMISSIONS.quotationManage);

/** The quotation version; `lock` holds it until the transaction ends. */
export const loadQuotation = async (tx: Tx, id: string, lock = false) => {
  const query = tx.select(columns).from(quotations).where(eq(quotations.id, id));

  return found((await (lock ? query.for('update') : query))[0], 'No such quotation');
};

const supplierNames = async (tx: Tx, ids: (string | null)[]) => {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];

  if (!wanted.length) return new Map<string, string>();

  const rows = await tx
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .where(inArray(suppliers.id, wanted));

  return new Map(rows.map((row) => [row.id, row.name]));
};

/** Stored days in the shape the itinerary editor reads: each with an id and its supplier's name. */
const editedDays = (quotationId: string, days: QuotationDay[], names: Map<string, string>) =>
  days.map((day, position) => ({
    ...day,
    id: `${quotationId}-${position}`,
    position,
    supplierName: day.supplierId ? (names.get(day.supplierId) ?? null) : null,
  }));

export const linesOf = (tx: Tx, quotationId: string) =>
  tx
    .select(lineColumns)
    .from(quotationLines)
    .where(eq(quotationLines.quotationId, quotationId))
    .orderBy(asc(quotationLines.position));

export const bookingForQuote = async (tx: Tx, quotationId: string) =>
  (await tx.select(bookingColumns).from(bookings).where(eq(bookings.quotationId, quotationId)))[0];

/** A quotation version in no language, as summaries and price lines name it: `E-10 · #1 · v2`. */
export const quotationRef = (
  enquiry: { number: number | string },
  quotation: Pick<QuotationRow, 'option' | 'version'>,
) => `E-${enquiry.number} · #${quotation.option} · v${quotation.version}`;

export const quotationView = async (tx: Tx, member: PluginMember, row: QuotationRow) => {
  const costs = maySeeCosts(member);
  const every = await linesOf(tx, row.id);
  const lines = costs ? every : [];
  const travellers = row.adults + row.children + row.infants;

  const names = await supplierNames(tx, [
    ...row.days.map((day) => day.supplierId),
    ...lines.map((line) => line.supplierId),
  ]);

  const { days, costTotal, ...shown } = row;

  return {
    ...shown,
    days: editedDays(row.id, days, names),
    lines: lines.map((line) => ({
      ...line,
      supplierName: line.supplierId ? (names.get(line.supplierId) ?? null) : null,
    })),
    costTotal: costs ? costTotal : null,
    marginPercent: costs ? marginPercent(costTotal, row.sellingTotal) : null,
    costsHidden: !costs,
    missingRates: every.filter((line) => line.costInSelling === null).length,
    travellers,
    // Infants take a seat while the organisation's setting says so (docs/architecture.md).
    seats: row.adults + row.children + ((await infantsTakeSeatsOf(tx)) ? row.infants : 0),
    averagePerTraveller: averageOf(row.sellingTotal, travellers),
    bookingId: (await bookingForQuote(tx, row.id))?.id ?? null,
  };
};

/** Every version of the enquiry's quotations: options in order, latest version first. */
const list = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      "An enquiry's quotations, by option and newest version first, with their days, cost lines and totals",
  })
  .input(z.object({ enquiryId: Id }))
  .output(z.array(Quotation))
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await tx
      .select(columns)
      .from(quotations)
      .where(eq(quotations.enquiryId, input.enquiryId))
      .orderBy(asc(quotations.option), desc(quotations.version));

    return Promise.all(rows.map((row) => quotationView(tx, member, row)));
  });

const get = reads(PERMISSIONS.enquiryView)
  .route({
    summary:
      'A quotation version: its day-by-day programme, cost lines, markup, selling total and status',
  })
  .input(z.object({ id: Id }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const row = await loadQuotation(tx, input.id);

    return quotationView(tx, member, row);
  });

export const quotationReads = { list, get };
