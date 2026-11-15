import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, percent, table } from '../table.ts';
import { channels, departures, tours } from './catalog.ts';

export const API_SCOPES = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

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

export const apiKeys = table(
  'api_keys',
  {
    ...base(),
    channelId: text().notNull(),
    name: text().notNull(),
    prefix: text().notNull(),
    keyHash: text().notNull(),
    scopes: text().array().$type<ApiScope[]>().notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    lastUsedAt: timestamp({ withTimezone: true }),
    createdBy: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_api_keys_org_hash_key').on(t.orgId, t.keyHash),
    index('tms_api_keys_org_channel_idx').on(t.orgId, t.channelId),
    foreignKey({
      name: 'tms_api_keys_channel_fk',
      columns: [t.orgId, t.channelId],
      foreignColumns: [channels.orgId, channels.id],
    }).onDelete('cascade'),
  ],
);
