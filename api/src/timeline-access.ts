import { verifyCoreAccessCheck } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import express from 'express';
import { config, PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { logger } from '#/logger.ts';

const options = { coreUrl: config.coreUrl, plugin: PLUGIN };

/** Historical entries can contain quote contacts. Core identifies the member, but sends no effective permissions. */
export const timelineAccess = express
  .Router()
  .post('/timelines/access', express.text({ type: '*/*', limit: '8kb' }), async (req, res) => {
    const body = typeof req.body === 'string' ? req.body : '';

    const check = await verifyCoreAccessCheck(req.headers.authorization, body, options).catch(
      () => null,
    );

    if (!check) {
      res.sendStatus(401);

      return;
    }

    try {
      const kind = await withOrg(check.orgId, async (tx) => {
        if (check.type === 'tms.tour') {
          const [tour] = await tx
            .select({ kind: tours.kind })
            .from(tours)
            .where(eq(tours.id, check.id));

          return tour?.kind;
        }

        if (check.type === 'tms.departure') {
          const [tour] = await tx
            .select({ kind: tours.kind })
            .from(departures)
            .innerJoin(tours, eq(tours.id, departures.tourId))
            .where(eq(departures.id, check.id));

          return tour?.kind;
        }

        return undefined;
      });

      if (kind !== 'private') {
        res.json({ allowed: kind === 'product' });

        return;
      }

      // Core's organisation owner has every booking permission. The callback cannot infer custom roles.
      const user = await core.forOrg(check.orgId).users.get({ id: check.userId });

      res.json({ allowed: user.role === 'owner' && user.status === 'active' });
    } catch (error) {
      logger.error({ err: error, type: check.type, id: check.id }, 'timeline access check failed');
      res.json({ allowed: false });
    }
  });
