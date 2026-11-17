import { type CustomerSignIn, verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express from 'express';
import { config } from '#/config.ts';
import { logger } from '#/logger.ts';
import { type Caller, callerOf, type PlanOf } from './caller.ts';
import { CUSTOMER_PREFIX, customerRouter } from './customer.ts';
import { addressOf, LIMITS, perMinute } from './limits.ts';
import { PUBLIC_PREFIX, publicRouter } from './router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const websiteRest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });
const customerRest = new OpenAPIHandler(customerRouter, { interceptors: [onError(failed)] });

const SIGN_IN_AGAIN = { code: 'UNAUTHORIZED', message: 'Sign in again' };

const callers = new WeakMap<express.Request, Caller>();

const travellers = new WeakMap<express.Request, CustomerSignIn>();

const lookups = new WeakSet<express.Request>();

const keyOf = (kind: string) => (req: express.Request) => {
  const caller = callers.get(req);

  return caller && `${kind}:${caller.keyId}`;
};

const travellerOf = (kind: string) => (req: express.Request) => {
  const customer = travellers.get(req);

  return customer && `${kind}:${customer.orgId}:${customer.customerId}`;
};

/** Every request from one address, before its key or token is checked, so guessing them is slow. */
const perAddress = (api: string) =>
  perMinute(LIMITS.address, (req) => `${api}:address:${addressOf(req)}`);

const travellerCalls = perMinute(LIMITS.travellerCalls, travellerOf('traveller'));

const travellerChanges = perMinute(LIMITS.travellerChanges, travellerOf('traveller-change'));

/** The traveller core signed in, or null without a valid customer token. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(() => null);

/** An origin such as `https://{subdomain}.tours.example.com`, as a pattern. */
const originPattern = (origin: string) =>
  new RegExp(
    `^${origin.replaceAll(/[.*+?^$()|[\]\\]/g, String.raw`\$&`).replaceAll('{subdomain}', '[a-z0-9-]+')}$`,
  );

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

/** `/public/v1`: a channel's website with its API key, and the traveller's token if signed in. */
export const websiteApi = (planOf: PlanOf) => {
  const router = express.Router();

  const keyChanges = perMinute(LIMITS.changes, (req) =>
    lookups.has(req) ? null : keyOf('key-change')(req),
  );

  router.use(perAddress('website'));
  router.use(async (req, res, next) => {
    const caller = await callerOf(req.header('x-api-key'));

    if ('refused' in caller) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: caller.refused });

      return;
    }

    if (req.headers.authorization) {
      const customer = await customerOf(req.headers.authorization);

      if (!customer || customer.orgId !== caller.orgId) {
        res.status(401).json(SIGN_IN_AGAIN);

        return;
      }

      travellers.set(req, customer);
    }

    callers.set(req, caller);
    next();
  });
  router.use(perMinute(LIMITS.calls, keyOf('key')), travellerCalls);
  router.post(
    '/bookings/find',
    perMinute(LIMITS.lookups, keyOf('key-lookup')),
    (req, _res, next) => {
      lookups.add(req);
      next();
    },
  );
  router.post('/*path', keyChanges, travellerChanges);
  router.patch('/*path', keyChanges, travellerChanges);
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

/** `/customer`: a traveller core signed in, from the operator's own website or app. */
export const customerApi = (planOf: PlanOf) => {
  const router = express.Router();

  router.use(cors({ origin: config.customerAppOrigins.map(originPattern), maxAge: 600 }));
  router.use(perAddress('customer'));
  router.use(async (req, res, next) => {
    const customer = await customerOf(req.headers.authorization);

    if (!customer) {
      res.status(401).json(SIGN_IN_AGAIN);

      return;
    }

    travellers.set(req, customer);
    next();
  });
  router.use(travellerCalls);
  router.post('/*path', travellerChanges);
  router.use(async (req, res, next) => {
    const customer = travellers.get(req);

    if (!customer) return next();

    const plan = await planFor(planOf, customer.orgId, res);

    if (!plan) return;

    const { matched } = await customerRest.handle(req, res, {
      prefix: CUSTOMER_PREFIX,
      context: { customer, plan },
    });

    if (!matched) next();
  });

  return router;
};
