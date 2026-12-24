import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  unique,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { bookings, passengers } from './bookings.ts';
import { channels, type NameTranslations, tours } from './catalog.ts';

/** How an add-on is counted: for each passenger who takes it, or once for the booking. */
export const ADDON_UNITS = ['per_passenger', 'per_booking'] as const;

export type AddonUnit = (typeof ADDON_UNITS)[number];

/**
 * The organisation's reusable add-ons: an extra written once (a horse ride, an airport transfer)
 * and copied into any tour that sells it. A tour's copy is its own; changing or deleting the
 * library item leaves it alone.
 */
export const addonLibrary = table(
  'addon_library',
  {
    ...base(),
    /** Null makes this record available to every sales channel. */
    channelId: text(),
    name: text().notNull(),
    description: text().notNull().default(''),
    translations: jsonb().$type<NameTranslations>().notNull().default({}),
    unit: text({ enum: ADDON_UNITS }).notNull().default('per_passenger'),
    /** In minor units of `currency`; a tour in another currency can't take it. */
    price: money().notNull(),
    currency: text().notNull(),
    active: boolean().notNull().default(true),
    createdBy: text().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'tms_addon_library_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
    unique('tms_addon_library_org_id_key').on(t.orgId, t.id),
    index('tms_addon_library_org_created_idx').on(t.orgId, t.createdAt, t.id),
    check('tms_addon_library_price_check', sql`${t.price} >= 0`),
  ],
);

/**
 * An extra a tour sells beside its seats: an optional excursion on one
 * itinerary day, a transfer, gear rental. Priced in the tour's currency and
 * invoiced under the tour's core product.
 */
export const addons = table(
  'addons',
  {
    ...base(),
    tourId: text().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    translations: jsonb().$type<NameTranslations>().notNull().default({}),
    unit: text({ enum: ADDON_UNITS }).notNull().default('per_passenger'),
    price: money().notNull(),
    /** Most a booking (or one passenger, per passenger) can take; null is no limit. */
    maxQuantity: integer(),
    /** The itinerary day an optional excursion runs on; null when it isn't tied to a day. */
    dayNumber: integer(),
    active: boolean().notNull().default(true),
    position: integer().notNull().default(0),
  },
  (t) => [
    unique('tms_addons_org_id_key').on(t.orgId, t.id),
    index('tms_addons_org_tour_idx').on(t.orgId, t.tourId, t.position),
    check('tms_addons_price_check', sql`${t.price} >= 0`),
    check('tms_addons_max_quantity_check', sql`${t.maxQuantity} is null or ${t.maxQuantity} > 0`),
    check('tms_addons_day_number_check', sql`${t.dayNumber} is null or ${t.dayNumber} > 0`),
    foreignKey({
      name: 'tms_addons_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
  ],
);

/**
 * An add-on a booking took: name, unit and price as they were when it was
 * added, so later catalogue edits leave sold bookings alone.
 */
export const bookingAddons = table(
  'booking_addons',
  {
    ...base(),
    bookingId: text().notNull(),
    addonId: text().notNull(),
    /** The passenger who takes a per-passenger add-on; null for a per-booking one. */
    passengerId: text(),
    name: text().notNull(),
    unit: text({ enum: ADDON_UNITS }).notNull(),
    unitPrice: money().notNull(),
    quantity: integer().notNull().default(1),
  },
  (t) => [
    unique('tms_booking_addons_org_booking_addon_passenger_key')
      .on(t.orgId, t.bookingId, t.addonId, t.passengerId)
      .nullsNotDistinct(),
    index('tms_booking_addons_org_addon_idx').on(t.orgId, t.addonId),
    check('tms_booking_addons_quantity_check', sql`${t.quantity} > 0`),
    foreignKey({
      name: 'tms_booking_addons_booking_fk',
      columns: [t.orgId, t.bookingId],
      foreignColumns: [bookings.orgId, bookings.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_booking_addons_addon_fk',
      columns: [t.orgId, t.addonId],
      foreignColumns: [addons.orgId, addons.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'tms_booking_addons_passenger_fk',
      columns: [t.orgId, t.passengerId],
      foreignColumns: [passengers.orgId, passengers.id],
    }).onDelete('cascade'),
  ],
);
