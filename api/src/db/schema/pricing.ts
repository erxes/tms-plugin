import { boolean, date, foreignKey, index, integer, text } from 'drizzle-orm/pg-core';
import { base, money, table } from '../table.ts';
import { channels, departures, PASSENGER_TYPES, tours } from './catalog.ts';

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
