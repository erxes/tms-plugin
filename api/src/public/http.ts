import { type CustomerSignIn, verifyCustomerToken, verifyPortalToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '#/config.ts';
import { logger } from '#/logger.ts';
import { channelOfPortal } from '#/modules/distribution/portals.ts';
import { type Caller, type PlanOf, portalCaller } from './caller.ts';
import { CUSTOMER_PREFIX, customerRouter } from './customer.ts';
import { PUBLIC_PREFIX, publicRouter } from './router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const portalRest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });
const customerRest = new OpenAPIHandler(customerRouter, { interceptors: [onError(failed)] });

export const LIMITS = { calls: 600, changes: 120, lookups: 60 };

const SIGN_IN_AGAIN = { code: 'UNAUTHORIZED', message: 'Sign in again' };

const SIGN_IN_AGAIN_REFUSED = { refused: SIGN_IN_AGAIN.message };

const callers = new WeakMap<express.Request, Caller>();

/** The customer key the portal's server traded for its token: its limits count per key. */
const portalKeys = new WeakMap<express.Request, string>();

const travellers = new WeakMap<express.Request, CustomerSignIn>();

/** The channel whose portal the traveller signed in to. */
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

/** Per customer key, or per traveller when core's agent calls with only their token. */
const perCaller = (limit: number, skip?: (req: express.Request) => boolean) =>
  perMinute(limit, (req) => portalKeys.get(req) ?? travellerOf(req), skip);

const perTraveller = (limit: number) => perMinute(limit, travellerOf);

/** The traveller core signed in, or null without a valid customer token. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(() => null);

/** The portal core gave this token for, or null without a valid portal token. */
const portalOf = (token: string) =>
  verifyPortalToken(token, { coreUrl: config.coreUrl }).catch(() => null);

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

/** Who calls `/public/v1`, or why not: the portal's server, with a signed-in traveller or not. */
const portalCallerOf = async (req: express.Request): Promise<Caller | { refused: string }> => {
  const token = req.header('x-portal-token');
  const portal = token ? await portalOf(token) : null;

  if (token && !portal) return { refused: 'This portal token is not valid: get a new one' };

  const customer = req.headers.authorization ? await customerOf(req.headers.authorization) : null;

  if (req.headers.authorization) {
    const elsewhere =
      portal && (customer?.orgId !== portal.orgId || customer.portalId !== portal.portalId);

    if (!customer || elsewhere) return SIGN_IN_AGAIN_REFUSED;

    travellers.set(req, customer);
  }

  const on = portal ?? customer;

  if (!on) return { refused: 'Send the portal token in the X-Portal-Token header' };

  if (portal) portalKeys.set(req, portal.keyId);

  return portalCaller(on.orgId, on.portalId);
};

/**
 * `/public/v1`: a channel's portal server with its portal token, and the traveller's token if
 * signed in. Core's agents send only the traveller's token and act as the traveller's portal.
 */
export const portalApi = (planOf: PlanOf) => {
  const router = express.Router();
  const changes = perCaller(LIMITS.changes, (req) => lookups.has(req));

  router.use(async (req, res, next) => {
    const caller = await portalCallerOf(req);

    if ('refused' in caller) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: caller.refused });

      return;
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

    const { matched } = await portalRest.handle(req, res, {
      prefix: PUBLIC_PREFIX,
      context: { caller, plan, customer: travellers.get(req) ?? null },
    });

    if (!matched) next();
  });

  return router;
};

/**
 * `/customer`: a traveller core signed in on one channel's portal, from that site or an app.
 * Any origin may ask, so a site can read a refusal and sign in again; only the channel's own web
 * addresses get data.
 */
export const customerApi = (planOf: PlanOf) => {
  const router = express.Router();

  router.use(cors({ origin: true, maxAge: 600 }));
  router.use(async (req, res, next) => {
    const customer = await customerOf(req.headers.authorization);
    const channel = customer && (await channelOfPortal(customer.orgId, customer.portalId));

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
      res.status(403).json({ code: 'FORBIDDEN', message: "Not one of this portal's addresses" });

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
