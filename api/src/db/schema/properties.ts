import type { z } from 'zod';
import { jsonb, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { table } from '../table.ts';

export const PROPERTY_TYPES = [
  'booking',
  'departure',
  'tour',
  'supplier',
  'resource',
  'channel',
] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number];

export type PropertyValue = z.infer<ReturnType<typeof z.json>>;

export const properties = table(
  'properties',
  {
    orgId: text().notNull(),
    recordType: text({ enum: PROPERTY_TYPES }).notNull(),
    recordId: text().notNull(),
    values: jsonb().$type<Record<string, PropertyValue>>().notNull().default({}),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.recordType, t.recordId], name: 'tms_properties_pkey' }),
  ],
);
