import { integer, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { table } from '../table.ts';

/**
 * Requests counted in the current one-minute window per key (an API key, a traveller, or a
 * client address the API key or token names the organisation of), shared by every replica.
 * Unlogged (drizzle/0013): a crash empties it, which only resets the windows. The hourly
 * `limits.sweep` job deletes windows that ended.
 */
export const rateLimits = table(
  'rate_limits',
  {
    orgId: text().notNull(),
    key: text().notNull(),
    points: integer().notNull(),
    windowEnds: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ name: 'tms_rate_limits_pkey', columns: [t.orgId, t.key] })],
);
