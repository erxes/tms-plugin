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
import { bankTransferAccount, base, money, percent, table } from '../table.ts';

export const TOUR_STATUSES = ['draft', 'published', 'archived'] as const;
export const ITINERARY_STATUSES = ['draft', 'published'] as const;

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
    tourType: text().notNull().default(''),
    durationDays: integer().notNull(),
    description: text().notNull().default(''),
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
    status: text({ enum: TOUR_STATUSES }).notNull().default('draft'),
    createdBy: text().notNull(),
    productId: text(),
    productSyncedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex(TOUR_CODE_INDEX).on(t.orgId, sql`lower(${t.code})`),
    uniqueIndex(TOUR_PRODUCT_INDEX)
      .on(t.orgId, t.productId)
      .where(sql`${t.productId} is not null`),
    index('tms_tours_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    unique('tms_tours_org_id_key').on(t.orgId, t.id),
  ],
);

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

export const itineraryDays = table(
  'itinerary_days',
  {
    ...base(),
    itineraryId: text().notNull(),
    dayNumber: integer().notNull(),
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
    supplierId: text(),
    notes: text().notNull().default(''),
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

/**
 * A price per passenger type. A channel's own rule beats the general ones,
 * a departure's own rule beats the tour's, a seasonal (dated) rule beats an
 * undated one, and then the highest group minimum the group reaches wins.
 */
export const priceRules = table(
  'price_rules',
  {
    ...base(),
    tourId: text().notNull(),
    departureId: text(),
    channelId: text(),
    passengerType: text({ enum: PASSENGER_TYPES }).notNull(),
    amount: money().notNull(),
    singleSupplement: money().notNull().default(0),
    /** Group pricing: applies when the booking has at least this many passengers. */
    minPassengers: integer().notNull().default(1),
    validFrom: date({ mode: 'string' }),
    validUntil: date({ mode: 'string' }),
    active: boolean().notNull().default(true),
    label: text().notNull().default(''),
  },
  (t) => [
    index('tms_price_rules_org_tour_idx').on(t.orgId, t.tourId),
    foreignKey({
      name: 'tms_price_rules_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_price_rules_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_price_rules_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }).onDelete('cascade'),
  ],
);

/** One row per organisation. */
export const settings = table(
  'settings',
  {
    ...base(),
    bookingPrefix: text().notNull().default('TB'),
    nextBookingNumber: integer().notNull().default(1),
    /** How long a hold keeps seats when none is asked for. */
    holdMinutes: integer().notNull().default(30),
    salesCloseHours: integer(),
    depositPercent: integer().notNull().default(0),
    confirmNeedsDeposit: boolean().notNull().default(false),
    confirmNeedsDetails: text({ enum: PASSENGER_DETAILS }).array().notNull().default([]),
    readinessChecklist: text().array().notNull().default(STANDARD_CHECKLIST),
    bookingCancelReasons: text()
      .array()
      .notNull()
      .default([
        'Аялагч төлөвлөгөөгөө өөрчилсөн',
        'Өвчтэй болсон',
        'Виз олгоогүй',
        'Андуурч захиалсан',
      ]),
    departureCancelReasons: text()
      .array()
      .notNull()
      .default([
        'Аялагч хүрэлцээгүй',
        'Цаг агаар',
        'Хөтөч эсвэл тээврийн хэрэгсэл боломжгүй',
        'Зам эсвэл байгалийн цогцолбор хаалттай',
      ]),
    defaultCurrency: text(),
    timezone: text().notNull().default('UTC'),
    defaultCancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    notifications: jsonb().$type<Record<string, unknown>[]>().notNull().default([]),
    /**
     * The payment accounts (core's gateway ids) bookings are paid through, in the order travellers
     * see them, unless the booking's channel has its own; empty: the organisation's default gateway.
     */
    paymentGatewayIds: text().array().notNull().default([]),
    /** The eBarimt config in core that issues the receipts; null: the organisation's default. */
    ebarimtId: text(),
    /**
     * The bank account travellers may transfer to, unless the booking's channel has its own;
     * null: none.
     */
    bankTransfer: bankTransferAccount(),
  },
  (t) => [uniqueIndex('tms_settings_org_key').on(t.orgId)],
);
