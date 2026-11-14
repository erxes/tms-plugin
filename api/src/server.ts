import { bearerOf, verifyPluginSession } from '@erxes/plugin-sdk';
import { onError, ORPCError } from '@orpc/server';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { config, PLUGIN } from '#/config.ts';
import { eventsRouter } from '#/events.ts';
import { logger } from '#/logger.ts';
import { callerOf, corePlan, type PlanOf } from '#/public/caller.ts';
import { PUBLIC_PREFIX, publicRouter } from '#/public/router.ts';
import { router } from '#/router.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const rpc = new RPCHandler(router, { interceptors: [onError(failed)] });
const rest = new OpenAPIHandler(publicRouter, { interceptors: [onError(failed)] });

/** The member behind a request from the plugin UI, or null without a valid session token. */
const memberOf = async (authorization: string | undefined) => {
  const token = bearerOf(authorization);

  if (!token) return null;

  return verifyPluginSession(token, { coreUrl: config.coreUrl, plugin: PLUGIN }).catch(() => null);
};

export const createApp = ({ planOf = corePlan }: { planOf?: PlanOf } = {}) => {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));
  // The plugin UI runs inside web and calls this API from web's origin.
  app.use(cors({ origin: config.coreUiOrigin, maxAge: 600 }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Core delivers the subscribed events (payments) here.
  app.use('/api', eventsRouter());

  // erxes-ui's pluginFetch adds a 5-minute session token core issued for this member and plugin.
  app.use('/api/rpc', async (req, res, next) => {
    const member = await memberOf(req.headers.authorization);

    if (!member) {
      res.status(401).json({ message: 'Open this plugin inside erxes to sign in' });

      return;
    }

    const { matched } = await rpc.handle(req, res, { prefix: '/api/rpc', context: { member } });

    if (!matched) next();
  });

  app.use(PUBLIC_PREFIX, async (req, res, next) => {
    const caller = await callerOf(req.headers.authorization);

    if (!caller) {
      res.status(401).json({ code: 'UNAUTHORIZED', message: 'Send an API key as a Bearer token' });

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
