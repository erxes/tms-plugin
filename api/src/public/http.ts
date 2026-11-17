import { verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express from 'express';
import { config } from '#/config.ts';
import { logger } from '#/logger.ts';
import { withOrg } from '#/db/client.ts';
import { type Caller, callerIn, keyedOrg, type PlanOf, type Refused } from './caller.ts';
import { CUSTOMER_PREFIX, customerRouter } from './customer.ts';
import { addressOf, countIn, LIMITS, tooMany } from './limits.ts';
import { PUBLIC_PREFIX, publicRouter } from './router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const websiteRest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });
const customerRest = new OpenAPIHandler(customerRouter, { interceptors: [onError(failed)] });

const SIGN_IN_AGAIN = { code: 'UNAUTHORIZED', message: 'Sign in again' };

type Checked = { busy: number } | Refused | { caller: Caller };

/** What a request adds to: its key's or traveller's calls, and changes or look-ups for a POST or PATCH. */
const limitsOf = (req: express.Request, keyId: string | null, customerId: string | null) => {
  const change = req.method === 'POST' || req.method === 'PATCH';
  const lookup = req.method === 'POST' && req.path === '/bookings/find';

  return [
    ...(keyId ? [{ key: `key:${keyId}`, points: LIMITS.calls }] : []),
    ...(keyId && lookup ? [{ key: `key-lookup:${keyId}`, points: LIMITS.lookups }] : []),
    ...(keyId && change && !lookup ? [{ key: `key-change:${keyId}`, points: LIMITS.changes }] : []),
    ...(customerId ? [{ key: `traveller:${customerId}`, points: LIMITS.travellerCalls }] : []),
    ...(customerId && change
      ? [{ key: `traveller-change:${customerId}`, points: LIMITS.travellerChanges }]
      : []),
  ];
};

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

  router.use(async (req, res, next) => {
    const key = req.header('x-api-key');
    const orgId = keyedOrg(key);

    if (typeof orgId !== 'string' || !key) {
      res.status(401).json({
        code: 'UNAUTHORIZED',
        message: typeof orgId === 'string' ? 'Send the API key' : orgId.refused,
      });

      return;
    }

    const customer = req.headers.authorization ? await customerOf(req.headers.authorization) : null;

    if (req.headers.authorization && customer?.orgId !== orgId) {
      res.status(401).json(SIGN_IN_AGAIN);

      return;
    }

    // One transaction: the address is counted before the key is looked up, so guessing keys
    // stops at the address's limit; then the key's and the traveller's limits.
    const checked = await withOrg(orgId, async (tx): Promise<Checked> => {
      const busy = await countIn(tx, orgId, [
        { key: `address:${addressOf(req)}`, points: LIMITS.address },
      ]);

      if (busy) return { busy };

      const caller = await callerIn(tx, orgId, key);

      if ('refused' in caller) return caller;

      const over = await countIn(
        tx,
        orgId,
        limitsOf(req, caller.keyId, customer?.customerId ?? null),
      );

      return over ? { busy: over } : { caller };
    });

    if ('busy' in checked) return tooMany(res, checked.busy);

    if ('refused' in checked) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: checked.refused });

      return;
    }

    const plan = await planFor(planOf, orgId, res);

    if (!plan) return;

    const { matched } = await websiteRest.handle(req, res, {
      prefix: PUBLIC_PREFIX,
      context: { caller: checked.caller, plan, customer },
    });

    if (!matched) next();
  });

  return router;
};

/** `/customer`: a traveller core signed in, from the operator's own website or app. */
export const customerApi = (planOf: PlanOf) => {
  const router = express.Router();

  router.use(cors({ origin: config.customerAppOrigins.map(originPattern), maxAge: 600 }));
  router.use(async (req, res, next) => {
    const customer = await customerOf(req.headers.authorization);

    if (!customer) {
      res.status(401).json(SIGN_IN_AGAIN);

      return;
    }

    const busy = await withOrg(customer.orgId, async (tx) =>
      countIn(tx, customer.orgId, limitsOf(req, null, customer.customerId)),
    );

    if (busy) return tooMany(res, busy);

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
