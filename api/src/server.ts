import { bearerOf, verifyPluginSession } from '@erxes/plugin-sdk';
import { pluginOpenApi, pluginRestHandler } from '@erxes/plugin-sdk/openapi';
import { onError, ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { automationRecordsRouter } from '#/automations.ts';
import { config, PLUGIN } from '#/config.ts';
import { manifest } from '#/core.ts';
import { eventsRouter } from '#/events.ts';
import { logger } from '#/logger.ts';
import { MTO_IN_PREFIX, mtoInApi } from '#/modules/mto/http.ts';
import { corePlan, type PlanOf } from '#/public/caller.ts';
import { CUSTOMER_PREFIX } from '#/public/customer.ts';
import { customerApi, portalApi } from '#/public/http.ts';
import { imagesRouter } from '#/public/images.ts';
import { PORTAL_PREFIX, portalDoc } from '#/public/router.ts';
import { router } from '#/router.ts';
import { timelineAccess } from '#/timeline-access.ts';

const failed = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

// The member procedures twice: RPC for the plugin UI, REST (documented below) for scripts.
const rpc = new RPCHandler(router, { interceptors: [onError(failed)] });
const memberRest = pluginRestHandler(router, { interceptors: [onError(failed)] });

/** Settings › Developer › API reference in core shows them (the manifest's `api.docs`). */
const docs = {
  member: pluginOpenApi(router, {
    plugin: PLUGIN,
    audience: 'member',
    title: manifest.title,
    version: manifest.version,
    description: manifest.description,
    server: `${config.publicUrl}/api`,
    prefix: '/member/v1',
  }),
  portal: portalDoc(manifest.version, config.publicUrl),
};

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

/** The API; requests log to `log` (tests pass their own). */
export const createApp = ({
  planOf = corePlan,
  log = logger,
}: { planOf?: PlanOf; log?: Logger } = {}) => {
  const app = express();

  app.disable('x-powered-by');
  // Behind core's or the host's proxy: req.ip is the visitor's, for the portal API's limits.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(pinoHttp({ logger: log }));
  // Core's API reference reads the documents from web at the organisation's own address.
  app.use(
    ['/api/rpc', '/api/member', '/api/openapi', '/api/automations', '/ui'],
    cors({ origin: true, credentials: false, maxAge: 600 }),
  );

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  for (const [audience, doc] of Object.entries(docs)) {
    app.get(`/api/openapi/${audience}.json`, async (_req, res) => {
      res.json(await doc);
    });
  }

  // Core delivers the subscribed events (payments) here.
  app.use('/api', eventsRouter(), timelineAccess);

  // MTO provisioning a workspace it made: MTO answering `status` for the code is the authority.
  app.use(MTO_IN_PREFIX, mtoInApi());

  // A 5-minute session token core issued for this member and plugin: erxes-ui's pluginFetch
  // adds it, and a script gets one from core with an API key.
  app.use('/api/rpc', signedIn('/api/rpc', rpc));
  app.use('/api/member/v1', signedIn('/api/member/v1', memberRest));
  // Records core's automation builder offers in pickers, for the same session token.
  app.use('/api', automationRecordsRouter(memberOf));

  // The channel's portal API, for its apps (publishable key) and server (secret key); its old
  // addresses while they move.
  app.use(PORTAL_PREFIX, portalApi(planOf, PORTAL_PREFIX));
  app.use('/public/v1', portalApi(planOf, '/public/v1'));
  app.use(CUSTOMER_PREFIX, customerApi(planOf));
  // Tour photos for the channels' websites: no token.
  app.use('/public/images', imagesRouter());

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  return app;
};
