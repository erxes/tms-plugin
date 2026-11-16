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

export const websiteDoc = (version: string, server: string) =>
  pluginOpenApi(publicRouter, {
    plugin: PLUGIN,
    audience: 'website',
    title: `${manifest.title} website API`,
    version,
    description: "What a channel's website calls with its API key (docs/public-api.md).",
    server,
    prefix: PUBLIC_PREFIX,
  });
