import { sql } from 'drizzle-orm';
import { boolean, foreignKey, index, integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, percent, table } from '../table.ts';
import { channels, departures, tours } from './catalog.ts';

export const listings = table(
  'channel_listings',
  {
    ...base(),
    channelId: text().notNull(),
    tourId: text().notNull(),
    departureId: text(),
    published: boolean().notNull().default(true),
    commissionPercent: percent(),
    allocation: integer(),
    cutoffDays: integer(),
    externalProductId: text(),
  },
  (t) => [
    uniqueIndex('tms_channel_listings_org_target_key').on(
      t.orgId,
      t.channelId,
      t.tourId,
      sql`coalesce(${t.departureId}, '')`,
    ),
    index('tms_channel_listings_org_tour_idx').on(t.orgId, t.tourId),
    foreignKey({
      name: 'tms_channel_listings_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_channel_listings_tour_fk',
      columns: [t.orgId, t.tourId],
      foreignColumns: [tours.orgId, tours.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_channel_listings_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
  ],
);
