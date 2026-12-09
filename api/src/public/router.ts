import { pluginOpenApi } from '@erxes/plugin-sdk/openapi';
import { PLUGIN } from '#/config.ts';
import { manifest } from '#/core.ts';
import { bankTransferRoutes } from './bankTransfer.ts';
import { bookingRoutes } from './bookings.ts';
import { catalogRoutes } from './catalog.ts';
import { tourRoutes } from './tours.ts';
import { meRouter } from './customer.ts';
import { paymentRoutes } from './payments.ts';
import { siteRoutes } from './site.ts';
import { websiteRoutes } from './website.ts';
import { publicEnquiries } from './enquiries.ts';

/** The portal API; `/public/v1` is its address before 2026-11-23, kept while sites move. */
export const PORTAL_PREFIX = '/portal/v1';

export const publicRouter = {
  site: siteRoutes.site,
  website: websiteRoutes.website,
  tours: { ...tourRoutes.tours, facets: siteRoutes.facets },
  ...catalogRoutes,
  enquiries: publicEnquiries,
  holds: bookingRoutes.holds,
  bookings: {
    ...bookingRoutes.bookings,
    ...paymentRoutes.bookings,
    ...bankTransferRoutes.bookings,
  },
  payments: { ...paymentRoutes.payments, ...bankTransferRoutes.payments },
  /** The signed-in traveller's own: `/me`, `/me/bookings/*`. */
  me: meRouter,
};

export const portalDoc = (version: string, server: string) =>
  pluginOpenApi(publicRouter, {
    plugin: PLUGIN,
    audience: 'portal',
    title: `${manifest.title} portal API`,
    version,
    description:
      "What a channel's web and mobile apps (publishable key) and its server (secret key) call with the portal's token, from a portal key made in core; `/me` routes are the signed-in traveller's (docs/public-api.md).",
    server,
    prefix: PORTAL_PREFIX,
  });
