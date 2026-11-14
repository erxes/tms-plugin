import { bookingRoutes } from './bookings.ts';
import { catalogRoutes } from './catalog.ts';

export const PUBLIC_PREFIX = '/api/v1';

export const publicRouter = { ...catalogRoutes, ...bookingRoutes };
