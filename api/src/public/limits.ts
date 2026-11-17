import { lt, sql } from 'drizzle-orm';
import type express from 'express';
import { type Tx, withOrg } from '#/db/client.ts';
import { rateLimits } from '#/db/schema/rateLimits.ts';

/** Requests a minute, each counted within the organisation the API key or token names. */
export const LIMITS = {
  /** Any request from one network address, before its API key is looked up. */
  address: 3000,
  /** Per API key. */
  calls: 600,
  changes: 120,
  lookups: 60,
  /** Per signed-in traveller, on the website API and the customer API together. */
  travellerCalls: 120,
  travellerChanges: 30,
};

/** One count a request adds to: `key` names it within the organisation. */
export interface Limit {
  key: string;
  points: number;
}

/**
 * Adds the request to each limit's current one-minute window in the transaction's
 * organisation, starting a new window once the last one ended: one upsert, so concurrent
 * requests on any replica each get their own count. Answers the seconds until every limit
 * it passed lets requests through again, or null when none was passed.
 */
export const countIn = async (tx: Tx, orgId: string, limits: Limit[]) => {
  if (!limits.length) return null;

  const counted = await tx
    .insert(rateLimits)
    .values(
      limits.map(({ key }) => ({
        orgId,
        key,
        points: 1,
        windowEnds: sql`now() + interval '1 minute'`,
      })),
    )
    .onConflictDoUpdate({
      target: [rateLimits.orgId, rateLimits.key],
      set: {
        points: sql`case when ${rateLimits.windowEnds} <= now() then 1 else ${rateLimits.points} + 1 end`,
        windowEnds: sql`case when ${rateLimits.windowEnds} <= now() then excluded.window_ends else ${rateLimits.windowEnds} end`,
      },
    })
    .returning({
      key: rateLimits.key,
      points: rateLimits.points,
      retryAfter: sql<number>`ceil(extract(epoch from ${rateLimits.windowEnds} - now()))`.mapWith(
        Number,
      ),
    });

  const passed = counted.filter(
    (row) => row.points > (limits.find((limit) => limit.key === row.key)?.points ?? Infinity),
  );

  return passed.length ? Math.max(1, ...passed.map((row) => row.retryAfter)) : null;
};

/** The 429 for a request past a limit. */
export const tooMany = (res: express.Response, retryAfter: number) => {
  res.set('Retry-After', String(retryAfter));
  res.status(429).json({
    code: 'RATE_LIMITED',
    message: `Too many requests: try again in ${retryAfter} seconds`,
  });
};

/** The client's address: `trust proxy` (server.ts) takes it from a private proxy's header. */
export const addressOf = (req: express.Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';

/** The `limits.sweep` job: deletes the organisation's windows that ended. */
export const sweepLimits = async (orgId: string) =>
  (
    await withOrg(orgId, (tx) =>
      tx
        .delete(rateLimits)
        .where(lt(rateLimits.windowEnds, sql`now()`))
        .returning({ key: rateLimits.key }),
    )
  ).length;
