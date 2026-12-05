import { pluginRestHandler } from '@erxes/plugin-sdk/openapi';
import { onError, ORPCError } from '@orpc/server';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { logger } from '#/logger.ts';
import { provision } from './provision.ts';

export const MTO_IN_PREFIX = '/api/mto-in/v1';

const logFailure = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

/** 30 provisioning calls a minute per address: MTO's retries, not a stranger's guesses. */
const perAddress = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `mto-provision:${req.ip ?? 'unknown'}`,
  validate: { keyGeneratorIpFallback: false },
  message: { code: 'RATE_LIMITED', message: 'Too many requests, try again in a minute' },
});

/**
 * `/api/mto-in/v1`: what MTO calls on TMS. Provisioning carries no member session; MTO itself
 * vouches for it by answering `status` for the code.
 */
export const mtoInApi = () => {
  const handler = pluginRestHandler({ provision }, { interceptors: [onError(logFailure)] });

  return Router().post('/provision', perAddress, async (req, res, next) => {
    const { matched } = await handler.handle(req, res, { prefix: MTO_IN_PREFIX, context: {} });

    if (!matched) next();
  });
};
