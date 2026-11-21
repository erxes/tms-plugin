import { type CustomerSignIn, verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '#/config.ts';
import { logger } from '#/logger.ts';
import { channelOfWebsite, websiteOfChannel } from '#/modules/distribution/websites.ts';
import { type Caller, callerOf, type PlanOf, websiteCallerOf } from './caller.ts';
import { CUSTOMER_PREFIX, customerRouter } from './customer.ts';
import { PUBLIC_PREFIX, publicRouter } from './router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const websiteRest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });
const customerRest = new OpenAPIHandler(customerRouter, { interceptors: [onError(failed)] });

export const LIMITS = { calls: 600, changes: 120, lookups: 60 };

const SIGN_IN_AGAIN = { code: 'UNAUTHORIZED', message: 'Sign in again' };

const callers = new WeakMap<express.Request, Caller>();

const travellers = new WeakMap<express.Request, CustomerSignIn>();

/** The channel whose website the traveller signed in to. */
const signedInOn = new WeakMap<express.Request, string>();

const lookups = new WeakSet<express.Request>();

const perMinute = (
  limit: number,
  keyOf: (req: express.Request) => string | undefined,
  skip?: (req: express.Request) => boolean,
) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    skip,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => keyOf(req) ?? 'unknown',
    validate: { keyGeneratorIpFallback: false },
    message: { code: 'RATE_LIMITED', message: 'Too many requests, try again in a minute' },
  });

const travellerOf = (req: express.Request) => {
  const customer = travellers.get(req);

  return customer && `${customer.orgId}:${customer.customerId}`;
};

/** Per key, or per traveller when core's agent calls with only their token. */
const perCaller = (limit: number, skip?: (req: express.Request) => boolean) =>
  perMinute(
    limit,
    (req) => (req.header('x-api-key') ? callers.get(req)?.keyId : travellerOf(req)),
    skip,
  );

const perTraveller = (limit: number) => perMinute(limit, travellerOf);

/** The traveller core signed in, or null without a valid customer token. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(() => null);

/** The key's channel's website id, saving it in core the first time; null when core fails. */
const websiteOfKey = async (caller: Caller) =>
  caller.websiteId ??
  websiteOfChannel(caller.orgId, caller.channelId).catch((error: unknown) => {
    logger.warn({ err: error, orgId: caller.orgId, channelId: caller.channelId }, 'no website');

    return null;
  });

/** The organisation's plan, or null once the answer (503 or 403) is sent. */
const planFor = async (planOf: PlanOf, orgId: string, res: express.Response) => {
  const plan = await planOf(orgId).catch((error: unknown) => {
    logger.error({ err: error, orgId }, 'no plan from core');

    return null;
  });

  if (!plan) {
    res.status(503).json({ code: 'SERVICE_UNAVAILABLE', message: 'Try again shortly' });

    return null;
  }

  if (plan.access === 'off') {
    res.status(403).json({ code: 'FORBIDDEN', message: 'Tours is off for this organisation' });

    return null;
  }

  return plan;
};

/**
 * `/public/v1`: a channel's website with its API key, and the traveller's token if signed in.
 * Core's agents send only the traveller's token and act by the organisation's website key.
 */
export const websiteApi = (planOf: PlanOf) => {
  const router = express.Router();
  const changes = perCaller(LIMITS.changes, (req) => lookups.has(req));

  router.use(async (req, res, next) => {
    const key = req.header('x-api-key');
    const customer = req.headers.authorization ? await customerOf(req.headers.authorization) : null;

    const caller =
      !key && customer
        ? await websiteCallerOf(customer.orgId, customer.websiteId)
        : await callerOf(key);

    if ('refused' in caller) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: caller.refused });

      return;
    }

    if (req.headers.authorization) {
      if (
        !customer ||
        customer.orgId !== caller.orgId ||
        customer.websiteId !== (await websiteOfKey(caller))
      ) {
        res.status(401).json(SIGN_IN_AGAIN);

        return;
      }

      travellers.set(req, customer);
    }

    callers.set(req, caller);
    next();
  });
  router.use(perCaller(LIMITS.calls));
  router.post('/bookings/find', perCaller(LIMITS.lookups), (req, _res, next) => {
    lookups.add(req);
    next();
  });
  router.post('/*path', changes);
  router.patch('/*path', changes);
  router.use(async (req, res, next) => {
    const caller = callers.get(req);

    if (!caller) return next();

    const plan = await planFor(planOf, caller.orgId, res);

    if (!plan) return;

    const { matched } = await websiteRest.handle(req, res, {
      prefix: PUBLIC_PREFIX,
      context: { caller, plan, customer: travellers.get(req) ?? null },
    });

    if (!matched) next();
  });

  return router;
};

/**
 * `/customer`: a traveller core signed in on one channel's website, from that site or an app.
 * Any origin may ask, so a site can read a refusal and sign in again; only the channel's own web
 * addresses get data.
 */
export const customerApi = (planOf: PlanOf) => {
  const router = express.Router();

  router.use(cors({ origin: true, maxAge: 600 }));
  router.use(async (req, res, next) => {
    const customer = await customerOf(req.headers.authorization);
    const channel = customer && (await channelOfWebsite(customer.orgId, customer.websiteId));

    if (!customer || !channel) {
      res.status(401).json(SIGN_IN_AGAIN);

      return;
    }

    if (!channel.active) {
      res.status(403).json({ code: 'FORBIDDEN', message: 'This channel is switched off' });

      return;
    }

    const origin = req.header('origin');

    if (origin && !channel.origins.includes(origin.toLowerCase())) {
      res.status(403).json({ code: 'FORBIDDEN', message: "Not one of this website's addresses" });

      return;
    }

    travellers.set(req, customer);
    signedInOn.set(req, channel.id);
    next();
  });
  router.use(perTraveller(LIMITS.calls));
  router.post('/*path', perTraveller(LIMITS.changes));
  router.use(async (req, res, next) => {
    const customer = travellers.get(req);
    const channelId = signedInOn.get(req);

    if (!customer || !channelId) return next();

    const plan = await planFor(planOf, customer.orgId, res);

    if (!plan) return;

    const { matched } = await customerRest.handle(req, res, {
      prefix: CUSTOMER_PREFIX,
      context: { customer, plan, channelId },
    });

    if (!matched) next();
  });

  return router;
};
