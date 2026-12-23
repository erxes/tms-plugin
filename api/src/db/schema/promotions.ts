import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { channels, tours } from './catalog.ts';

export const PROMOTION_KINDS = ['percent', 'amount'] as const;

/**
 * A promo code a traveller or staff enter on a booking: a percent off, or an amount off in one
 * currency. Uses are the bookings that carry it and are not cancelled, so nothing counts them.
 */
export const promotions = table(
  'promotions',
  {
    ...base(),
    /** Null makes this record available to every sales channel. */
    channelId: text(),
    /** Kept in capitals; entered in any case. */
    code: text().notNull(),
    name: text().notNull().default(''),
    kind: text({ enum: PROMOTION_KINDS }).notNull(),
    /** Percent off, 1 to 100, for `percent`. */
    percent: integer(),
    /** Amount off in minor units of `currency`, for `amount`. */
    amount: money(),
    /** The bookings' currency: needed for an amount off or a minimum subtotal. */
    currency: text(),
    validFrom: date({ mode: 'string' }),
    validUntil: date({ mode: 'string' }),
    /** How many bookings may carry it; null is no limit. */
    usageLimit: integer(),
    /** How many of one booker's bookings may carry it; null is no limit. */
    perCustomerLimit: integer(),
    /** The least a booking must come to before the code, in `currency`. */
    minSubtotal: money(),
    /** The one tour it is for; null is every tour. */
    tourId: text(),
    active: boolean().notNull().default(true),
    createdBy: text().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'tms_promotions_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }),
    uniqueIndex('tms_promotions_org_code_key').on(t.orgId, t.code),
    unique('tms_promotions_org_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'tms_promotions_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
    check(
      'tms_promotions_kind_check',
      sql`(${t.kind} = 'percent' and ${t.percent} between 1 and 100 and ${t.amount} is null)
    or (${t.kind} = 'amount' and ${t.amount} > 0 and ${t.percent} is null and ${t.currency} is not null)`,
    ),
    check(
      'tms_promotions_limits_check',
      sql`coalesce(${t.usageLimit}, 1) > 0 and coalesce(${t.perCustomerLimit}, 1) > 0
    and (${t.minSubtotal} is null or (${t.minSubtotal} > 0 and ${t.currency} is not null))
    and (${t.validFrom} is null or ${t.validUntil} is null or ${t.validFrom} <= ${t.validUntil})`,
    ),
  ],
);
