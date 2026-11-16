import { bearerOf, verifyPluginSession } from '@erxes/plugin-sdk';
import { pluginOpenApi } from '@erxes/plugin-sdk/openapi';
import { onError, ORPCError } from '@orpc/server';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { config, PLUGIN } from '#/config.ts';
import { manifest } from '#/core.ts';
import { eventsRouter } from '#/events.ts';
import { logger } from '#/logger.ts';
import { type Caller, callerOf, corePlan, type PlanOf } from '#/public/caller.ts';
import { PUBLIC_PREFIX, publicRouter } from '#/public/router.ts';
import { router } from '#/router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

// The member procedures twice: RPC for the plugin UI, REST (documented below) for scripts.
const rpc = new RPCHandler(router, { interceptors: [onError(failed)] });
const memberRest = new OpenAPIHandler(router, { interceptors: [onError(failed)] });
const rest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });

/** Settings › Developer › API reference in core shows it (the manifest's `api.docs`). */
const memberDoc = pluginOpenApi(router, {
  plugin: PLUGIN,
  audience: 'member',
  title: manifest.title,
  version: manifest.version,
  description: manifest.description,
  server: `${config.publicUrl}/api`,
  prefix: '/member/v1',
});

/** `/public/v1`, outside `api.url`: what a channel's website calls with its key. */
const websiteDoc = pluginOpenApi(publicRouter, {
  plugin: PLUGIN,
  audience: 'website',
  title: `${manifest.title} website API`,
  version: manifest.version,
  description: "What a channel's website calls with its API key (docs/public-api.md).",
  server: config.publicUrl,
  prefix: PUBLIC_PREFIX,
});

export const LIMITS = { calls: 600, changes: 120 };

const callers = new WeakMap<express.Request, Caller>();

/** Per key, so one website's traffic never slows another's. */
const perKey = (perMinute: number) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => callers.get(req)?.keyId ?? 'unknown',
    validate: { keyGeneratorIpFallback: false },
    message: { code: 'RATE_LIMITED', message: 'Too many requests, try again in a minute' },
  });

/** The member behind a request from the plugin UI, or null without a valid session token. */
const memberOf = async (authorization: string | undefined) => {
  const token = bearerOf(authorization);

  if (!token) return null;

  return verifyPluginSession(token, { coreUrl: config.coreUrl, plugin: PLUGIN }).catch(() => null);
};

/** Runs `handler`'s procedures at `prefix` for the member a session token signs in. */
const signedIn =
  (prefix: `/${string}`, handler: typeof rpc | typeof memberRest): express.RequestHandler =>
  async (req, res, next) => {
    const member = await memberOf(req.headers.authorization);

    if (!member) {
      res.status(401).json({ message: 'Send a session token for this plugin from core' });

      return;
    }

    const { matched } = await handler.handle(req, res, { prefix, context: { member } });

    if (!matched) next();
  };

export const createApp = ({ planOf = corePlan }: { planOf?: PlanOf } = {}) => {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger, redact: ['req.headers.authorization', 'req.headers["x-api-key"]'] }));
  // Core's API reference reads the document from web at the organisation's own address.
  app.use(
    ['/api/rpc', '/api/member', '/api/openapi', '/ui'],
    cors({ origin: true, credentials: false, maxAge: 600 }),
  );

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/openapi/member.json', async (_req, res) => {
    res.json(await memberDoc);
  });

  app.get('/api/openapi/website.json', async (_req, res) => {
    res.json(await websiteDoc);
  });

  // Core delivers the subscribed events (payments) here.
  app.use('/api', eventsRouter());

  // A 5-minute session token core issued for this member and plugin: erxes-ui's pluginFetch
  // adds it, and a script gets one from core with an API key.
  app.use('/api/rpc', signedIn('/api/rpc', rpc));
  app.use('/api/member/v1', signedIn('/api/member/v1', memberRest));

  app.use(PUBLIC_PREFIX, async (req, res, next) => {
    const caller = await callerOf(req.header('x-api-key'));

    if ('refused' in caller) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: caller.refused });

      return;
    }

    callers.set(req, caller);
    next();
  });
  app.use(PUBLIC_PREFIX, perKey(LIMITS.calls));
  app.post(`${PUBLIC_PREFIX}/*path`, perKey(LIMITS.changes));
  app.patch(`${PUBLIC_PREFIX}/*path`, perKey(LIMITS.changes));
  app.use(PUBLIC_PREFIX, async (req, res, next) => {
    const caller = callers.get(req);

    if (!caller) {
      res
        .status(401)
        .json({ code: 'UNAUTHORIZED', message: 'Send the API key in the x-api-key header' });

      return;
    }

    const plan = await planOf(caller.orgId).catch((error: unknown) => {
      logger.error({ err: error, orgId: caller.orgId }, 'no plan from core');

      return null;
    });

    if (!plan) {
      res.status(503).json({ code: 'SERVICE_UNAVAILABLE', message: 'Try again shortly' });

      return;
    }

    if (plan.access === 'off') {
      res.status(403).json({ code: 'FORBIDDEN', message: 'Tours is off for this organisation' });

      return;
    }

    const { matched } = await rest.handle(req, res, {
      prefix: PUBLIC_PREFIX,
      context: { caller, plan },
    });

    if (!matched) next();
  });

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  return app;
};
