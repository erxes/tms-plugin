import { pluginOpenApi } from '@erxes/plugin-sdk/openapi';
import { PLUGIN } from '#/config.ts';
import { manifest } from '#/core.ts';
import { bookingRoutes } from './bookings.ts';
import { catalogRoutes } from './catalog.ts';
import { paymentRoutes } from './payments.ts';

export const PUBLIC_PREFIX = '/public/v1';

export const publicRouter = {
  ...catalogRoutes,
  holds: bookingRoutes.holds,
  bookings: { ...bookingRoutes.bookings, ...paymentRoutes.bookings },
};

export const portalDoc = (version: string, server: string) =>
  pluginOpenApi(publicRouter, {
    plugin: PLUGIN,
    audience: 'portal',
    title: `${manifest.title} portal API`,
    version,
    description: "What a channel's portal server calls with its portal token (docs/public-api.md).",
    server,
    prefix: PUBLIC_PREFIX,
  });
