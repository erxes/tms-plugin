import { bigint, integer, text } from 'drizzle-orm/pg-core';
import { table } from '../table.ts';

/**
 * Request counts for the public routes' rate limits, shared by every replica, as core's
 * `core_rate_limits`. rate-limiter-flexible's RateLimiterPostgres owns the rows and inserts
 * by position, so the columns keep its names and order: `expire` is when the window ends,
 * in epoch milliseconds. Counted before any organisation is known, so no org_id. Unlogged
 * (drizzle/0013): a crash empties it, which only resets the windows.
 */
export const rateLimits = table('rate_limits', {
  key: text().primaryKey(),
  points: integer().notNull().default(0),
  expire: bigint({ mode: 'number' }),
});
