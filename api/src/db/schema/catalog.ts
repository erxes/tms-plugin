import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { bankTransferAccount, base, paymentTerms, percent, table } from '../table.ts';

export const TOUR_STATUSES = ['draft', 'published', 'archived'] as const;

/** Who travels: visitors arriving (inbound), residents going abroad (outbound) or at home. */
export const TOUR_MARKETS = ['inbound', 'outbound', 'domestic'] as const;

/**
 * How a tour runs. A scheduled tour sells seats on dated departures; an on-request tour runs when
 * a customer asks, so it needs no departure or fixed seats. Pricing is a separate matter.
 */
export const TOUR_SCHEDULINGS = ['scheduled', 'on_request'] as const;

/**
 * How a tour's price is worked out, whatever its scheduling: per passenger by type, one price for
 * the whole group, or on request (no price list; a quote is made for each enquiry).
 */
export const PRICING_MODES = ['per_person', 'per_group', 'on_request'] as const;

/**
 * A product is sold from the catalogue. A private trip carries one booked quotation's own
 * programme and departure: it never shows in the catalogue, on a channel or in core's products.
 */
export const TOUR_KINDS = ['product', 'private'] as const;
export const ITINERARY_STATUSES = ['draft', 'published'] as const;

/** The languages tour content is written in. A tour's own fields are in its `contentLanguage`. */
export const CONTENT_LANGUAGES = ['mn', 'en'] as const;

export const DEPARTURE_STATUSES = [
  'draft',
  'open',
  'closed',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export const PASSENGER_TYPES = ['adult', 'child', 'infant'] as const;

export const BOOKING_CHANNELS = ['direct', 'agent', 'website', 'api'] as const;

/** What a channel's portal may do through the website API (`portalScopes`). */
export const API_SCOPES = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
  'enquiries:write',
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

export const PASSENGER_DETAILS = [
  'lastName',
  'contact',
  'birthDate',
  'nationality',
  'documentNumber',
  'emergencyContact',
] as const;

export const STANDARD_CHECKLIST = [
  'Хөтөч томилох',
  'Тээврийн хэрэгсэл, жолооч томилох',
  'Нийлүүлэгчийн үйлчилгээг баталгаажуулах',
  'Аялагчдын эцсийн жагсаалтыг шалгах',
  'Хөтөчид зааварчилгаа өгөх',
];

/** Refund share by how many days before the start a booking is cancelled, most days first. */
export interface CancellationTier {
  daysBefore: number;
  refundPercent: number;
}

/** Codes are unique per organisation, ignoring case. */
export const TOUR_CODE_INDEX = 'tms_tours_org_code_key';

export const TOUR_PRODUCT_INDEX = 'tms_tours_org_product_key';

/** A tour product: what is sold. Departures are its dated runs. */
export const tours = table(
  'tours',
  {
    ...base(),
    code: text().notNull(),
    name: text().notNull(),
    category: text().notNull().default(''),
    destination: text().notNull().default(''),
    /**
     * Retired free text, replaced by `scheduling` and `market`. Nothing writes it; the link job
     * moves unambiguous values to those fields, and the public API still shows it as deprecated.
     */
    tourType: text().notNull().default(''),
    /** Null until a member sets it. */
    market: text({ enum: TOUR_MARKETS }),
    scheduling: text({ enum: TOUR_SCHEDULINGS }).notNull().default('scheduled'),
    pricingMode: text({ enum: PRICING_MODES }).notNull().default('per_person'),
    kind: text({ enum: TOUR_KINDS }).notNull().default('product'),
    durationDays: integer().notNull(),
    /** The language the tour's own text is in; translations hold the others. */
    contentLanguage: text({ enum: CONTENT_LANGUAGES }).notNull().default('mn'),
    /** A line or two for lists and cards. */
    summary: text().notNull().default(''),
    description: text().notNull().default(''),
    highlights: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    importantInfo: text().notNull().default(''),
    terms: text().notNull().default(''),
    seoTitle: text().notNull().default(''),
    seoDescription: text().notNull().default(''),
    /** Where it goes, in order; `destination` keeps them joined for lists, filters and the v1 API. */
    destinations: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    difficulty: text().notNull().default(''),
    minGroupSize: integer().notNull().default(1),
    maxGroupSize: integer(),
    included: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    excluded: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Prices and revenue of every departure are in this currency (ISO 4217). */
    currency: text().notNull(),
    cancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    /** Its own payment terms; null: the organisation's (`tms_settings.payment_terms`). */
    paymentTerms: paymentTerms(),
    status: text({ enum: TOUR_STATUSES }).notNull().default('draft'),
    createdBy: text().notNull(),
    productId: text(),
    /** Latest linked product gallery. Null until captured for a pre-revision installation. */
    productImageIds: text().array(),
    /** Original fallback gallery for immutable revisions made before they captured file IDs. */
    legacyProductImageIds: text().array(),
    productSyncedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex(TOUR_CODE_INDEX).on(t.orgId, sql`lower(${t.code})`),
    check(
      'tms_tours_market_check',
      sql`${t.market} is null or ${t.market} in ('inbound', 'outbound', 'domestic')`,
    ),
    check('tms_tours_scheduling_check', sql`${t.scheduling} in ('scheduled', 'on_request')`),
    check('tms_tours_kind_check', sql`${t.kind} in ('product', 'private')`),
    check('tms_tours_content_language_check', sql`${t.contentLanguage} in ('mn', 'en')`),
    check(
      'tms_tours_pricing_mode_check',
      sql`${t.pricingMode} in ('per_person', 'per_group', 'on_request')`,
    ),
    uniqueIndex(TOUR_PRODUCT_INDEX)
      .on(t.orgId, t.productId)
      .where(sql`${t.productId} is not null`),
    index('tms_tours_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    unique('tms_tours_org_id_key').on(t.orgId, t.id),
  ],
);

/** The language and older translations captured when this itinerary is published. */
export interface ItineraryPublication {
  contentLanguage: (typeof CONTENT_LANGUAGES)[number];
  translations: { dayId: string; language: string; words: DayWords }[];
}

/**
 * One version of a tour's day-by-day programme. A published version never
 * changes; editing one starts the next draft, and a departure keeps the
 * version it runs.
 */
export const itineraries = table(
  'itineraries',
  {
    ...base(),
    tourId: text().notNull(),
    version: integer().notNull(),
    status: text({ enum: ITINERARY_STATUSES }).notNull().default('draft'),
    coverImageId: text(),
    publication: jsonb().$type<ItineraryPublication>(),
    notes: text().notNull().default(''),
    publishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('tms_itineraries_org_tour_version_key').on(t.orgId, t.tourId, t.version),
    unique('tms_itineraries_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_itineraries_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
  ],
);

/** A day's words in a language besides its tour's own; a field left out shows the tour's own. */
export interface DayWords {
  title?: string;
  description?: string;
  location?: string;
  activities?: string[];
  accommodation?: string;
  transport?: string;
  meals?: string[];
  meetingPoint?: string;
  preparation?: string;
  safety?: string;
  optionalActivities?: string;
}

/** A day's translations by language. The tour's own language never has one. */
export type DayTranslations = Partial<Record<(typeof CONTENT_LANGUAGES)[number], DayWords>>;

/** A record's name and description in a language besides its own; a field left out shows its own. */
export interface NameWords {
  name?: string;
  description?: string;
}

export type NameTranslations = Partial<Record<(typeof CONTENT_LANGUAGES)[number], NameWords>>;

export const itineraryDays = table(
  'itinerary_days',
  {
    ...base(),
    itineraryId: text().notNull(),
    dayNumber: integer().notNull(),
    imageIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    position: integer().notNull().default(0),
    title: text().notNull(),
    description: text().notNull().default(''),
    location: text().notNull().default(''),
    startTime: text(),
    endTime: text(),
    activities: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    meals: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    accommodation: text().notNull().default(''),
    transport: text().notNull().default(''),
    meetingPoint: text().notNull().default(''),
    meetingTime: text(),
    preparation: text().notNull().default(''),
    safety: text().notNull().default(''),
    optionalActivities: text().notNull().default(''),
    supplierId: text(),
    notes: text().notNull().default(''),
    translations: jsonb().$type<DayTranslations>().notNull().default({}),
  },
  (t) => [
    index('tms_itinerary_days_org_itinerary_idx').on(
      t.orgId,
      t.itineraryId,
      t.dayNumber,
      t.position,
    ),
    foreignKey({
      name: 'tms_itinerary_days_itinerary_fk',
      columns: [t.orgId, t.itineraryId],
      foreignColumns: [itineraries.orgId, itineraries.id],
    }).onDelete('cascade'),
  ],
);

/** A dated run of a tour, with its seats. Seats taken are counted from bookings and holds. */
export const departures = table(
  'departures',
  {
    ...base(),
    tourId: text().notNull(),
    itineraryId: text(),
    /** The booking on this private departure links to the accepted quotation used for planning. */
    fitPlanReviewedAt: timestamp({ withTimezone: true }),
    code: text().notNull(),
    startDate: date({ mode: 'string' }).notNull(),
    endDate: date({ mode: 'string' }).notNull(),
    departureTime: text(),
    returnTime: text(),
    capacity: integer().notNull(),
    minParticipants: integer().notNull().default(1),
    /** No new bookings or holds after this moment. */
    bookingCutoff: timestamp({ withTimezone: true }),
    status: text({ enum: DEPARTURE_STATUSES }).notNull().default('draft'),
    /** Operations signed off the readiness checklist. */
    readyAt: timestamp({ withTimezone: true }),
    readyBy: text(),
    cancelReason: text(),
    notes: text().notNull().default(''),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_departures_org_code_key').on(t.orgId, sql`lower(${t.code})`),
    check(
      'tms_departures_capacity_check',
      sql`${t.capacity} > 0 and ${t.minParticipants} between 0 and ${t.capacity}`,
    ),
    index('tms_departures_org_start_idx').on(t.orgId, t.startDate, t.id),
    index('tms_departures_org_tour_idx').on(t.orgId, t.tourId, t.startDate),
    unique('tms_departures_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_departures_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }),
    foreignKey({
      name: 'tms_departures_itinerary_fk',
      columns: [t.orgId, t.itineraryId],
      foreignColumns: [itineraries.orgId, itineraries.id],
    }),
  ],
);

export const channels = table(
  'channels',
  {
    ...base(),
    name: text().notNull(),
    kind: text({ enum: BOOKING_CHANNELS }).notNull().default('api'),
    commissionPercent: percent().notNull().default(0),
    active: boolean().notNull().default(true),
    notes: text().notNull().default(''),
    /** Retired: a portal's web addresses are core's (Settings › Portals). Nothing reads or writes it. */
    origins: text().array().notNull().default([]),
    /**
     * Its portal in core, the id its portal tokens and customer tokens name; null until a member
     * picks one. Core owns the portal's name and web addresses (Settings › Portals).
     */
    portalId: text(),
    /** Retired: a member picks the channel's portal (`channels.setPortal`). Nothing reads or writes it. */
    portalShared: boolean().notNull().default(false),
    /** What the portal's server, with its portal key, may do through the website API. */
    portalScopes: text()
      .array()
      .$type<ApiScope[]>()
      .notNull()
      .default(sql`'{catalog:read}'`),
    /**
     * Its own payment accounts (core's gateway ids), in the order its travellers see them; empty:
     * the Tours default (`tms_settings.payment_gateway_ids`).
     */
    paymentGatewayIds: text().array().notNull().default([]),
    /** Its own eBarimt config in core; null: the Tours default (`tms_settings.ebarimt_id`). */
    ebarimtId: text(),
    /** Its own payment terms, ahead of the tour's and the organisation's; null: none. */
    paymentTerms: paymentTerms(),
    /** Its own bank-transfer account; null: the Tours default (`tms_settings.bank_transfer`). */
    bankTransfer: bankTransferAccount(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_channels_org_name_key').on(t.orgId, sql`lower(${t.name})`),
    unique('tms_channels_org_id_key').on(t.orgId, t.id),
    uniqueIndex('tms_channels_org_portal_key').on(t.orgId, t.portalId),
  ],
);
