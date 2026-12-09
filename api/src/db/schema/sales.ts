import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { channels, TOUR_MARKETS, tours } from './catalog.ts';
import { suppliers, supplierServices } from './operations.ts';

/**
 * A request for a tailor-made, private or FIT trip, from its first contact to a booking. The
 * statuses after `in_progress` follow its quotations: issuing one makes it `quoted`, accepting one
 * `accepted`, booking that one `booked`. A member marks it `lost`, and reopens it.
 */
export const ENQUIRY_STATUSES = [
  'new',
  'in_progress',
  'quoted',
  'accepted',
  'booked',
  'lost',
] as const;

/**
 * A quotation version. A draft is edited; issuing freezes it. A later version of the same option
 * replaces an issued one (`superseded`) once it is issued itself. The customer accepts or
 * declines an issued one; when they accept another option, the rest are `not_selected`.
 */
export const QUOTATION_STATUSES = [
  'draft',
  'issued',
  'accepted',
  'declined',
  'expired',
  'superseded',
  'not_selected',
] as const;

/** A supplier's service, or any other cost (a permit, a fee, a buffer). */
export const QUOTATION_LINE_KINDS = ['supplier', 'additional'] as const;

/** A tailor-made day as an itinerary day has it; stored with its quotation version. */
export interface QuotationDay {
  dayNumber: number;
  title: string;
  description: string;
  location: string;
  startTime: string | null;
  endTime: string | null;
  activities: string[];
  meals: string[];
  accommodation: string;
  transport: string;
  supplierId: string | null;
  notes: string;
}

export const enquiries = table(
  'enquiries',
  {
    ...base(),
    /** 1, 2, 3… per organisation, shown as `E-1`. Gaps are allowed. */
    number: integer().notNull(),
    /** The core customer who asked and would book. */
    customerId: text().notNull(),
    /** The agency (a core company) the request came through, if any. */
    companyId: text(),
    /** The customer's name as typed, for lists and search. */
    contactName: text().notNull().default(''),
    /** Contact as submitted on the website, even when Core matched an existing customer. */
    contactEmail: text(),
    contactPhone: text(),
    market: text({ enum: TOUR_MARKETS }).notNull(),
    destinations: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Exact dates, or the window the trip must fit in when `flexibleDates`. */
    travelFrom: date({ mode: 'string' }),
    travelUntil: date({ mode: 'string' }),
    flexibleDates: boolean().notNull().default(false),
    /** How many days the trip lasts, when the dates are a window. */
    durationDays: integer(),
    adults: integer().notNull().default(1),
    children: integer().notNull().default(0),
    infants: integer().notNull().default(0),
    accommodation: text().notNull().default(''),
    transport: text().notNull().default(''),
    guideNeeded: boolean().notNull().default(false),
    guideLanguages: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    budget: money(),
    budgetCurrency: text(),
    specialRequests: text().notNull().default(''),
    /** A tour to start the programme from; its published itinerary seeds a new quotation. */
    tourId: text(),
    channelId: text(),
    websiteRequestId: text(),
    websiteRequestHash: text(),
    assignedTo: text(),
    status: text({ enum: ENQUIRY_STATUSES }).notNull().default('new'),
    lostReason: text().notNull().default(''),
    notes: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    unique('tms_enquiries_org_id_key').on(t.orgId, t.id),
    uniqueIndex('tms_enquiries_org_number_key').on(t.orgId, t.number),
    index('tms_enquiries_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    index('tms_enquiries_org_customer_idx').on(t.orgId, t.customerId),
    uniqueIndex('tms_enquiries_website_request_key')
      .on(t.orgId, t.channelId, t.websiteRequestId)
      .where(sql`${t.websiteRequestId} is not null`),
    check(
      'tms_enquiries_travellers_check',
      sql`${t.adults} >= 0 and ${t.children} >= 0 and ${t.infants} >= 0 and ${t.adults} + ${t.children} + ${t.infants} > 0`,
    ),
    check(
      'tms_enquiries_dates_check',
      sql`${t.travelUntil} is null or ${t.travelFrom} is null or ${t.travelUntil} >= ${t.travelFrom}`,
    ),
    check(
      'tms_enquiries_budget_check',
      sql`${t.budget} is null or (${t.budget} >= 0 and ${t.budgetCurrency} is not null)`,
    ),
    foreignKey({
      name: 'tms_enquiries_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }),
    foreignKey({
      name: 'tms_enquiries_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
  ],
);

export const quotations = table(
  'quotations',
  {
    ...base(),
    enquiryId: text().notNull(),
    /** Option 1, 2, 3…: alternatives offered side by side. */
    option: integer().notNull(),
    /** Revisions of one option, 1 first; each keeps its own content. */
    version: integer().notNull(),
    label: text().notNull().default(''),
    status: text({ enum: QUOTATION_STATUSES }).notNull().default('draft'),
    /** The selling currency: every line converts into it at its own rate. */
    currency: text().notNull(),
    validUntil: date({ mode: 'string' }),
    adults: integer().notNull(),
    children: integer().notNull().default(0),
    infants: integer().notNull().default(0),
    /** Percent added to the total cost, up to 2 decimals, kept exact. */
    markupPercent: numeric({ precision: 7, scale: 2, mode: 'string' }).notNull().default('0'),
    days: jsonb().$type<QuotationDay[]>().notNull().default([]),
    included: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    excluded: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    internalNotes: text().notNull().default(''),
    customerNotes: text().notNull().default(''),
    /** Kept with the content: the sum of the lines in the selling currency, and the price. */
    costTotal: money().notNull().default(0),
    sellingTotal: money().notNull().default(0),
    issuedAt: timestamp({ withTimezone: true }),
    issuedBy: text(),
    decidedAt: timestamp({ withTimezone: true }),
    decidedBy: text(),
    declineReason: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    unique('tms_quotations_org_id_key').on(t.orgId, t.id),
    uniqueIndex('tms_quotations_org_option_version_key').on(
      t.orgId,
      t.enquiryId,
      t.option,
      t.version,
    ),
    // One draft per option, and one accepted quotation per enquiry.
    uniqueIndex('tms_quotations_org_draft_key')
      .on(t.orgId, t.enquiryId, t.option)
      .where(sql`${t.status} = 'draft'`),
    uniqueIndex('tms_quotations_org_accepted_key')
      .on(t.orgId, t.enquiryId)
      .where(sql`${t.status} = 'accepted'`),
    check(
      'tms_quotations_travellers_check',
      sql`${t.adults} >= 0 and ${t.children} >= 0 and ${t.infants} >= 0 and ${t.adults} + ${t.children} + ${t.infants} > 0`,
    ),
    check(
      'tms_quotations_amounts_check',
      sql`${t.costTotal} >= 0 and ${t.sellingTotal} >= 0 and ${t.markupPercent} >= 0`,
    ),
    foreignKey({
      name: 'tms_quotations_enquiry_fk',
      columns: [t.orgId, t.enquiryId],
      foreignColumns: [enquiries.orgId, enquiries.id],
    }),
  ],
);

export const quotationLines = table(
  'quotation_lines',
  {
    ...base(),
    quotationId: text().notNull(),
    position: integer().notNull(),
    kind: text({ enum: QUOTATION_LINE_KINDS }).notNull(),
    supplierId: text(),
    serviceId: text(),
    dayNumber: integer(),
    description: text().notNull().default(''),
    /** Up to 3 decimals (1.5 nights), kept exact. */
    quantity: numeric({ precision: 14, scale: 3, mode: 'string' }).notNull(),
    /** In the line's own currency's smallest unit. */
    unitCost: money().notNull(),
    currency: text().notNull(),
    /**
     * Selling currency per unit of the line's currency, as a member entered it; 1 for the same
     * currency. Null until given: the selling currency changed, or none was typed yet.
     */
    exchangeRate: numeric({ precision: 18, scale: 8, mode: 'string' }),
    /** quantity × unit cost × rate, in the selling currency's smallest unit, rounded half up; null without a rate. */
    costInSelling: money(),
  },
  (t) => [
    index('tms_quotation_lines_org_quotation_idx').on(t.orgId, t.quotationId, t.position),
    check(
      'tms_quotation_lines_amounts_check',
      sql`${t.quantity} > 0 and ${t.unitCost} >= 0 and ${t.exchangeRate} > 0 and ${t.costInSelling} >= 0`,
    ),
    foreignKey({
      name: 'tms_quotation_lines_quotation_fk',
      columns: [t.orgId, t.quotationId],
      foreignColumns: [quotations.orgId, quotations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_quotation_lines_supplier_fk',
      columns: [t.orgId, t.supplierId],
      foreignColumns: [suppliers.orgId, suppliers.id],
    }),
    foreignKey({
      name: 'tms_quotation_lines_service_fk',
      columns: [t.orgId, t.serviceId],
      foreignColumns: [supplierServices.orgId, supplierServices.id],
    }),
  ],
);
