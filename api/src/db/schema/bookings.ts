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
import { z } from 'zod';
import { base, money, rate, table } from '../table.ts';
import { quotations } from './sales.ts';
import {
  BOOKING_CHANNELS,
  type CancellationTier,
  channels,
  departures,
  PASSENGER_TYPES,
  PRICING_MODES,
  tours,
} from './catalog.ts';

export const HOLD_STATUSES = ['active', 'confirmed', 'released'] as const;

export const BOOKING_STATUSES = [
  'pending',
  'on_hold',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
] as const;

export const ATTENDANCE = ['expected', 'checked_in', 'no_show'] as const;

export const ROOM_TYPES = ['single', 'twin', 'double', 'triple'] as const;

export type RoomType = (typeof ROOM_TYPES)[number];

/**
 * The room a passenger asks for: a room type, or `shared`, a twin with another solo traveller.
 * Only `single` pays the price rule's single supplement.
 */
export const ROOM_PREFERENCES = [...ROOM_TYPES, 'shared'] as const;

export type RoomPreference = (typeof ROOM_PREFERENCES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'refunded',
  'cancelled',
  'expired',
  'failed',
] as const;

/** Booking statuses whose passengers take seats. drizzle/0013's seat trigger lists them too. */
export const SEAT_TAKING = ['confirmed', 'in_progress', 'completed', 'no_show'] as const;

/** What a priced line is when its label is not a rule's own: the UI words it in the member's language. */
export const PRICE_LINE_KEYS = ['agreed_price'] as const;

export const PriceLine = z.object({
  /** In English, for whoever reads the snapshot as text; `labelKey` says what it is. */
  label: z.string(),
  labelKey: z.enum(PRICE_LINE_KEYS).optional(),
  /** What the line refers to, in no language: `E-10 · #1 · v2` for a quotation. */
  reference: z.string().optional(),
  passengerType: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  amount: z.int(),
  ruleId: z.string(),
  /** Set on an add-on's line; the tour's own lines have none. */
  addonId: z.string().optional(),
});

/** What a booking's price was made of when it was quoted. */
export const PriceSnapshot = z.object({
  /** How the tour was priced; missing on bookings priced before pricing modes, all per person. */
  pricingMode: z.enum(PRICING_MODES).optional(),
  lines: z.array(PriceLine),
  subtotal: z.int(),
  discount: z.int(),
  total: z.int(),
  commissionPercent: z.number(),
  commission: z.int(),
  quotedAt: z.string(),
});

export type PriceSnapshot = z.infer<typeof PriceSnapshot>;

/**
 * Seats kept for a while: a booking being made here, or a cart in another
 * plugin. Only TMS creates, confirms and releases holds. A hold past
 * `expires_at` keeps no seats, so nothing has to sweep it.
 */
export const holds = table(
  'holds',
  {
    ...base(),
    departureId: text().notNull(),
    channelId: text(),
    seats: integer().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    status: text({ enum: HOLD_STATUSES }).notNull().default('active'),
    /** A retried request with the same key gets the same hold. */
    idempotencyKey: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    index('tms_holds_org_departure_idx').on(t.orgId, t.departureId, t.status),
    check('tms_holds_seats_check', sql`${t.seats} > 0`),
    uniqueIndex('tms_holds_org_idempotency_key')
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    unique('tms_holds_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_holds_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }),
    foreignKey({
      name: 'tms_holds_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
  ],
);

export const bookings = table(
  'bookings',
  {
    ...base(),
    number: text().notNull(),
    tourId: text().notNull(),
    departureId: text().notNull(),
    itineraryId: text(),
    customerId: text(),
    /**
     * The traveller who may see and pay it online (`/me`): they booked it signed in, or claimed it
     * with its guest key. Not the CRM customer (`customerId`), which core matches by email.
     */
    ownerCustomerId: text(),
    /** Core deleted the customer: the typed contact keeps their name, and the link job leaves it. */
    customerDeletedAt: timestamp({ withTimezone: true }),
    typedName: text('contact_name').notNull().default(''),
    typedEmail: text('contact_email').notNull().default(''),
    typedPhone: text('contact_phone').notNull().default(''),
    channel: text({ enum: BOOKING_CHANNELS }).notNull().default('direct'),
    channelId: text(),
    agentName: text().notNull().default(''),
    status: text({ enum: BOOKING_STATUSES }).notNull().default('pending'),
    holdId: text(),
    currency: text().notNull(),
    price: jsonb().$type<PriceSnapshot>().notNull(),
    totalAmount: money().notNull(),
    /** Retired: the payment schedule (`tms_payment_dues`) holds the deposit. Nothing reads or writes it. */
    depositAmount: money().notNull().default(0),
    paidAmount: money().notNull().default(0),
    refundedAmount: money().notNull().default(0),
    cancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    externalReference: text(),
    idempotencyKey: text(),
    requestFingerprint: text(),
    notes: text().notNull().default(''),
    confirmedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelReason: text(),
    refundPercent: integer(),
    payingSince: timestamp({ withTimezone: true }),
    /** Booked from this accepted quotation, at its agreed price; one booking per quotation. */
    quotationId: text(),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_bookings_org_number_key').on(t.orgId, t.number),
    check(
      'tms_bookings_amounts_check',
      sql`${t.totalAmount} >= 0 and ${t.depositAmount} >= 0 and ${t.paidAmount} >= 0 and ${t.refundedAmount} >= 0`,
    ),
    check('tms_bookings_refund_percent_check', sql`${t.refundPercent} between 0 and 100`),
    uniqueIndex('tms_bookings_org_idempotency_key')
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('tms_bookings_org_created_idx').on(t.orgId, t.createdAt.desc(), t.id.desc()),
    index('tms_bookings_org_departure_idx').on(t.orgId, t.departureId, t.status),
    index('tms_bookings_org_customer_idx').on(t.orgId, t.customerId),
    index('tms_bookings_org_owner_idx')
      .on(t.orgId, t.ownerCustomerId)
      .where(sql`${t.ownerCustomerId} is not null`),
    index('tms_bookings_org_channel_idx').on(t.orgId, t.channelId, t.departureId),
    uniqueIndex('tms_bookings_org_quotation_key')
      .on(t.orgId, t.quotationId)
      .where(sql`${t.quotationId} is not null`),
    foreignKey({
      name: 'tms_bookings_quotation_fk',
      columns: [t.orgId, t.quotationId],
      foreignColumns: [quotations.orgId, quotations.id],
    }),
    unique('tms_bookings_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_bookings_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }),
    foreignKey({
      name: 'tms_bookings_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }),
    foreignKey({
      name: 'tms_bookings_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
    foreignKey({
      name: 'tms_bookings_hold_fk',
      columns: [t.orgId, t.holdId],
      foreignColumns: [holds.orgId, holds.id],
    }),
  ],
);

export const PAYMENT_DUE_KINDS = ['deposit', 'installment', 'balance'] as const;

/**
 * A booking's payment schedule: what is due by when, oldest first, summing to the booking's total.
 * Whether a row is paid is not stored: the booking's payments cover the rows oldest due first.
 */
export const paymentDues = table(
  'payment_dues',
  {
    ...base(),
    bookingId: text().notNull(),
    kind: text({ enum: PAYMENT_DUE_KINDS }).notNull(),
    dueDate: date({ mode: 'string' }).notNull(),
    amount: money().notNull(),
  },
  (t) => [
    check('tms_payment_dues_amount_check', sql`${t.amount} > 0`),
    index('tms_payment_dues_org_booking_idx').on(t.orgId, t.bookingId, t.dueDate),
    foreignKey({
      name: 'tms_payment_dues_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }).onDelete('cascade'),
  ],
);

export const passengers = table(
  'passengers',
  {
    ...base(),
    bookingId: text().notNull(),
    departureId: text().notNull(),
    customerId: text(),
    /** Core deleted the customer: the typed details keep theirs, and the link job leaves them. */
    customerDeletedAt: timestamp({ withTimezone: true }),
    /**
     * A traveller of the booking who is not a core customer: the link job leaves them, and their
     * name and details stay on this row. Their name may come later.
     */
    travellerOnly: boolean().notNull().default(false),
    /**
     * Whether the passenger takes a departure seat, fixed when they are added: an infant takes
     * one only while the organisation's `infantsTakeSeats` is on. Rows from before the setting
     * all take one, so changing it never frees or takes seats already sold.
     */
    takesSeat: boolean().notNull().default(true),
    typedFirstName: text('first_name').notNull().default(''),
    typedLastName: text('last_name').notNull().default(''),
    passengerType: text({ enum: PASSENGER_TYPES }).notNull().default('adult'),
    /** Retired: `room_type` holds the room a passenger asks for. Nothing reads or writes it. */
    singleRoom: boolean().notNull().default(false),
    roomType: text({ enum: ROOM_PREFERENCES }).notNull().default('twin'),
    /** Another passenger of the same booking to room with. */
    shareWithId: text(),
    typedEmail: text('email').notNull().default(''),
    typedPhone: text('phone').notNull().default(''),
    typedBirthDate: date('birth_date', { mode: 'string' }),
    typedNationality: text('nationality').notNull().default(''),
    typedDocumentType: text('document_type').notNull().default(''),
    typedDocumentNumber: text('document_number').notNull().default(''),
    typedDocumentExpiry: date('document_expiry', { mode: 'string' }),
    typedEmergencyContact: text('emergency_contact').notNull().default(''),
    specialRequirements: text().notNull().default(''),
    typedDietaryRequirements: text('dietary_requirements').notNull().default(''),
    attendance: text({ enum: ATTENDANCE }).notNull().default('expected'),
    checkedInAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('tms_passengers_org_id_key').on(t.orgId, t.id),
    index('tms_passengers_org_booking_idx').on(t.orgId, t.bookingId),
    index('tms_passengers_org_departure_idx').on(t.orgId, t.departureId, t.typedLastName),
    index('tms_passengers_org_customer_idx').on(t.orgId, t.customerId),
    foreignKey({
      name: 'tms_passengers_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_passengers_share_with_fk',
      columns: [t.orgId, t.shareWithId],
      foreignColumns: [t.orgId, t.id],
    }),
  ],
);

/** A core invoice asked for a booking; core's payment events keep it current. */
export const payments = table(
  'payments',
  {
    ...base(),
    bookingId: text().notNull(),
    invoiceId: text().notNull(),
    amount: money().notNull(),
    paidAmount: money().notNull().default(0),
    refundedAmount: money().notNull().default(0),
    status: text({ enum: PAYMENT_STATUSES }).notNull().default('pending'),
    createdBy: text().notNull(),
    /**
     * Set when no gateway took the booking's currency and the invoice was made in the
     * organisation's currency instead: the invoice's currency, its amount and the rate used
     * (1 booking currency = `exchangeRate` invoice currency). The amounts above stay in the
     * booking's currency.
     */
    invoiceCurrency: text(),
    invoiceAmount: money(),
    exchangeRate: rate(),
  },
  (t) => [
    uniqueIndex('tms_payments_org_invoice_key').on(t.orgId, t.invoiceId),
    unique('tms_payments_org_booking_id_key').on(t.orgId, t.bookingId, t.id),
    check(
      'tms_payments_amounts_check',
      sql`${t.amount} > 0 and ${t.paidAmount} >= 0 and ${t.refundedAmount} >= 0`,
    ),
    check(
      'tms_payments_invoice_fx_check',
      sql`(${t.invoiceCurrency} is null and ${t.invoiceAmount} is null and ${t.exchangeRate} is null)
    or (${t.invoiceCurrency} is not null and ${t.invoiceAmount} > 0 and ${t.exchangeRate} > 0)`,
    ),
    index('tms_payments_org_booking_idx').on(t.orgId, t.bookingId),
    foreignKey({
      name: 'tms_payments_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }),
  ],
);
