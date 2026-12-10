import { isIP } from 'node:net';
import {
  type CustomerSignIn,
  PortalRequestError,
  verifyCustomerToken,
  verifyPortalRequest,
} from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { config } from '#/config.ts';
import { logger } from '#/logger.ts';
import { channelOfPortal, portalOrigins } from '#/modules/distribution/portals.ts';
import { type Caller, type PlanOf, portalCaller } from './caller.ts';
import { acceptsEnquiries } from './enquiries.ts';
import { sendBookingImage } from './bookingImages.ts';
import { publicRouter } from './router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const portalRest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });

/** A server's limits a minute; a publishable key's caller gets a quarter of each. */
export const LIMITS = { calls: 600, changes: 120, lookups: 60, enquiries: 6, portalEnquiries: 60 };

type Prefix = '/portal/v1' | '/public/v1' | '/customer';

const refuse = (res: express.Response, status: number, code: string, message: string) => {
  res.status(status).json({ code, message });
};

const callers = new WeakMap<express.Request, Caller>();

const travellers = new WeakMap<express.Request, CustomerSignIn>();

/** Whom each call is limited as (`verifyPortalRequest`'s `visitor`), per organisation. */
const visitors = new WeakMap<express.Request, string>();

const lookups = new WeakSet<express.Request>();

const perMinute = (
  limit: number | ((req: express.Request) => number),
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

/**
 * Per visitor: a publishable key's caller by address, at a quarter of a server's limit; a
 * server by the visitor it names in `X-Visitor-Ip`, or as one caller when it names none; core's
 * agent per agent.
 */
const perVisitor = (limit: number, skip?: (req: express.Request) => boolean) =>
  perMinute(
    (req) => (visitors.get(req)?.includes(':ip:') ? Math.ceil(limit / 4) : limit),
    (req) => visitors.get(req),
    skip,
  );

const perTraveller = (limit: number) =>
  perMinute(limit, (req) => {
    const customer = travellers.get(req);

    return customer && `${customer.orgId}:${customer.customerId}`;
  });

const enquiryVisitor = (req: express.Request) => {
  const caller = callers.get(req);
  const visitor = visitors.get(req);

  if (!caller || !visitor) return visitor;

  const prefix = `${caller.orgId}:ip:`;

  if (!visitor.startsWith(prefix)) return visitor;

  const ip = visitor.slice(prefix.length);

  return isIP(ip)
    ? `${prefix}${ipKeyGenerator(ip, 64)}`
    : `${caller.orgId}:portal:${caller.portalId}`;
};

const skipEnquiryLimits = (req: express.Request) => {
  const caller = callers.get(req);

  return !caller || !acceptsEnquiries(caller);
};

/** One set of limits for `/portal/v1` and its old addresses. */
const limits = {
  calls: perVisitor(LIMITS.calls),
  changes: perVisitor(LIMITS.changes, (req) => lookups.has(req)),
  lookups: perVisitor(LIMITS.lookups),
  enquiries: perMinute(LIMITS.enquiries, enquiryVisitor, skipEnquiryLimits),
  portalEnquiries: perMinute(
    LIMITS.portalEnquiries,
    (req) => {
      const caller = callers.get(req);

      return caller && `${caller.orgId}:${caller.portalId}`;
    },
    skipEnquiryLimits,
  ),
  travellerCalls: perTraveller(LIMITS.calls),
  travellerChanges: perTraveller(LIMITS.changes),
};

/** The organisation's plan, or null once the answer (503 or 403) is sent. */
const planFor = async (planOf: PlanOf, orgId: string, res: express.Response) => {
  const plan = await planOf(orgId).catch((error: unknown) => {
    logger.error({ err: error, orgId }, 'no plan from core');

    return null;
  });

  if (!plan) {
    refuse(res, 503, 'SERVICE_UNAVAILABLE', 'Try again shortly');

    return null;
  }

  if (plan.access === 'off') {
    refuse(res, 403, 'FORBIDDEN', 'Tours is off for this organisation');

    return null;
  }

  return plan;
};

/**
 * The portal token names the portal, and so its channel; a traveller's token with it must be for
 * that portal, and a browser must hold a publishable key's token from its own address. Core's
 * agent may send the traveller's token alone and acts as the traveller's portal.
 */
const portalCall: express.RequestHandler = async (req, res, next) => {
  let call;

  try {
    call = await verifyPortalRequest(
      {
        portalToken: req.header('x-portal-token'),
        authorization: req.header('authorization'),
        origin: req.header('origin'),
        ip: req.ip,
        visitorIp: req.header('x-visitor-ip'),
      },
      { coreUrl: config.coreUrl },
    );
  } catch (error) {
    if (!(error instanceof PortalRequestError)) return next(error);

    return refuse(res, error.status, error.code, error.message);
  }

  const acting = req.header('x-act-as');

  if (acting !== undefined && acting !== 'guest') {
    return refuse(res, 400, 'BAD_REQUEST', 'X-Act-As takes one value: guest');
  }

  // A company's server may act as the guest it serves (`X-Act-As: guest`): its checkout then gets
  // guest keys and the guest's rules, so the site can't open a booking its visitor has no key to.
  const server = call.key?.kind === 'secret' && acting !== 'guest';
  const caller = await portalCaller(call.orgId, call.portalId, server);

  if ('refused' in caller) return refuse(res, 401, 'UNAUTHORIZED', caller.refused);

  callers.set(req, caller);

  if (call.customer) travellers.set(req, call.customer);
  visitors.set(req, `${call.orgId}:${call.visitor}`);
  next();
};

/** Runs the portal's procedures at `prefix` for the caller checked before, under its plan. */
const handle =
  (planOf: PlanOf, prefix: Prefix): express.RequestHandler =>
  async (req, res, next) => {
    const caller = callers.get(req);

    if (!caller) return next();

    const plan = await planFor(planOf, caller.orgId, res);

    if (!plan) return;

    const { matched } = await portalRest.handle(req, res, {
      prefix,
      context: {
        caller,
        plan,
        customer: travellers.get(req) ?? null,
        guestKey: req.header('x-booking-key') ?? null,
      },
    });

    if (!matched) next();
  };

const imageHandler =
  (planOf: PlanOf, account: boolean): express.RequestHandler =>
  async (req, res, next) => {
    const caller = callers.get(req);

    if (!caller) return next();

    if (!(await planFor(planOf, caller.orgId, res))) return;

    await sendBookingImage(
      res,
      {
        caller,
        customer: travellers.get(req) ?? null,
        guestKey: req.header('x-booking-key') ?? null,
      },
      req.params,
      account,
    );
  };

/**
 * The channel's portal API at `prefix`: `/portal/v1`, which web and mobile apps call with a
 * publishable key's token and servers with a secret key's, and `/public/v1`, its address before
 * 2026-11-23, kept while sites move. Any page may call `/portal/v1` (CORS without cookies: the
 * token decides, `verifyPortalRequest`). `/me/*` routes are the signed-in traveller's.
 */
export const portalApi = (planOf: PlanOf, prefix: '/portal/v1' | '/public/v1') => {
  const router = express.Router();

  if (prefix === '/portal/v1') router.use(cors({ origin: true, maxAge: 600 }));
  router.use(portalCall);
  router.use(limits.calls);
  router.post('/enquiries', limits.enquiries, limits.portalEnquiries);
  router.post('/bookings/find', limits.lookups, (req, _res, next) => {
    lookups.add(req);
    next();
  });
  router.post('/*path', limits.changes);
  router.patch('/*path', limits.changes);
  router.get('/me/bookings/:number/itinerary-images/:fileId', imageHandler(planOf, true));
  router.get('/bookings/:id/itinerary-images/:fileId', imageHandler(planOf, false));
  router.use(handle(planOf, prefix));

  return router;
};

/** The traveller core signed in, or null without a valid customer token. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(() => null);

/**
 * The traveller with their token alone, on the channel whose portal they signed in to. A
 * browser gets data only on the portal's web addresses, as Settings › Portals has them.
 */
const signedInTraveller: express.RequestHandler = async (req, res, next) => {
  const customer = await customerOf(req.headers.authorization);
  const channel = customer && (await channelOfPortal(customer.orgId, customer.portalId));

  if (!customer || !channel) return refuse(res, 401, 'UNAUTHORIZED', 'Sign in again');

  if (!channel.active) return refuse(res, 403, 'FORBIDDEN', 'This channel is switched off');

  const origin = req.header('origin');
  const origins = origin ? await portalOrigins(customer.orgId, customer.portalId) : [];

  if (!origins) return refuse(res, 503, 'SERVICE_UNAVAILABLE', 'Try again shortly');

  if (origin && !origins.includes(origin.toLowerCase())) {
    return refuse(res, 403, 'FORBIDDEN', "Not one of this portal's addresses");
  }

  callers.set(req, {
    orgId: customer.orgId,
    channelId: channel.id,
    portalId: customer.portalId,
    scopes: channel.portalScopes,
    server: false,
  });
  travellers.set(req, customer);

  // `/customer/bookings` is `/portal/v1/me/bookings`.
  const path = /^\/me(?:[/?]|$)/.test(req.url) ? req.url : `/me${req.url}`;

  req.url = path;
  req.originalUrl = `/customer${path}`;
  next();
};

/**
 * `/customer`: the `/portal/v1/me` routes at their address before 2026-11-23, with the
 * traveller's token alone. Kept while apps move. Any origin may ask, so a site can read a
 * refusal and sign in again; only the portal's web addresses get data.
 */
export const customerApi = (planOf: PlanOf) => {
  const router = express.Router();

  router.use(cors({ origin: true, maxAge: 600 }));
  router.use(signedInTraveller);
  router.use(limits.travellerCalls);
  router.post('/*path', limits.travellerChanges);
  router.get('/me/bookings/:number/itinerary-images/:fileId', imageHandler(planOf, true));
  router.use(handle(planOf, '/customer'));

  return router;
};
