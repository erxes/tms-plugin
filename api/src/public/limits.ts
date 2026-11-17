import { getTableName } from 'drizzle-orm';
import type express from 'express';
import { RateLimiterPostgres, RateLimiterRes } from 'rate-limiter-flexible';
import { pool } from '#/db/client.ts';
import { rateLimits } from '#/db/schema/rateLimits.ts';

/** Requests a minute. A key's limits are its website's; a traveller's and an address's sit beside them. */
export const LIMITS = {
  /** Any request from one network address, before its key or token is checked. */
  address: 3000,
  /** Per API key. */
  calls: 600,
  changes: 120,
  lookups: 60,
  /** Per signed-in traveller, on the website API and the customer API alike. */
  travellerCalls: 120,
  travellerChanges: 30,
};

const WINDOW_SECONDS = 60;

type KeyOf = (req: express.Request) => string | null | undefined;

/**
 * A fixed one-minute window per key, counted in `tms_rate_limits`, so every replica
 * shares one count. A request `keyOf` gives no key for is not counted.
 */
export const perMinute = (points: number, keyOf: KeyOf): express.RequestHandler => {
  const limiter = new RateLimiterPostgres({
    // The limiter names its statements; a transaction pooler can't keep named statements,
    // so they go to the pool unnamed, as core sends them.
    storeClient: {
      query: async (query: { text: string; values?: unknown[] }) =>
        pool.query(query.text, query.values),
    },
    storeType: 'pool',
    tableName: getTableName(rateLimits),
    // The table comes from the migrations, never from the limiter.
    tableCreated: true,
    points,
    duration: WINDOW_SECONDS,
  });

  return async (req, res, next) => {
    const key = keyOf(req);

    if (!key) {
      next();

      return;
    }

    try {
      await limiter.consume(key);
    } catch (rejection) {
      if (!(rejection instanceof RateLimiterRes)) throw rejection;

      const retryAfter = Math.ceil(rejection.msBeforeNext / 1000);

      res.set('Retry-After', String(retryAfter));
      res.status(429).json({
        code: 'RATE_LIMITED',
        message: `Too many requests: try again in ${retryAfter} seconds`,
      });

      return;
    }

    next();
  };
};

/** The client's address: `trust proxy` (server.ts) takes it from a private proxy's header. */
export const addressOf = (req: express.Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';
