import type { RouterClient } from '@orpc/server';
import { bookingProcedures } from '#/modules/bookings/bookings.ts';
import { createProcedures } from '#/modules/bookings/create.ts';
import { holdProcedures } from '#/modules/bookings/holds.ts';
import { lifecycleProcedures } from '#/modules/bookings/lifecycle.ts';
import { passengerProcedures } from '#/modules/bookings/passengers.ts';
import { reinstateProcedures } from '#/modules/bookings/reinstate.ts';
import { paymentProcedures } from '#/modules/bookings/payments.ts';
import { costProcedures } from '#/modules/costing/costs.ts';
import { travelProcedures } from '#/modules/customers/travel.ts';
import { departureProcedures } from '#/modules/departures/departures.ts';
import { channelProcedures } from '#/modules/distribution/channels.ts';
import { apiKeyProcedures } from '#/modules/distribution/keys.ts';
import { listingProcedures } from '#/modules/distribution/listings.ts';
import { departureLifecycle } from '#/modules/departures/lifecycle.ts';
import { operationProcedures } from '#/modules/operations/readiness.ts';
import { taskProcedures } from '#/modules/operations/tasks.ts';
import { priceProcedures } from '#/modules/pricing/rules.ts';
import { reportProcedures } from '#/modules/reports/reports.ts';
import { assignmentProcedures } from '#/modules/resources/assignments.ts';
import { resourceProcedures } from '#/modules/resources/resources.ts';
import { settingsProcedures } from '#/modules/settings/settings.ts';
import { supplierProcedures } from '#/modules/suppliers/suppliers.ts';
import { itineraryProcedures } from '#/modules/tours/itineraries.ts';
import { tourLifecycle } from '#/modules/tours/lifecycle.ts';
import { tourProcedures } from '#/modules/tours/tours.ts';

/** Every procedure, served at `/api/rpc/<group>/<name>`. */
export const router = {
  tours: { ...tourProcedures, ...tourLifecycle },
  itineraries: itineraryProcedures,
  departures: { ...departureProcedures, ...departureLifecycle },
  prices: priceProcedures,
  holds: holdProcedures,
  bookings: {
    ...bookingProcedures,
    ...createProcedures,
    ...lifecycleProcedures,
    ...reinstateProcedures,
  },
  passengers: passengerProcedures,
  customers: travelProcedures,
  payments: paymentProcedures,
  operations: operationProcedures,
  tasks: taskProcedures,
  resources: resourceProcedures,
  assignments: assignmentProcedures,
  suppliers: supplierProcedures,
  costs: costProcedures,
  reports: reportProcedures,
  channels: channelProcedures,
  listings: listingProcedures,
  apiKeys: apiKeyProcedures,
  settings: settingsProcedures,
};

/** The typed client the UI builds (`ui/src/orpc.ts`). */
export type Client = RouterClient<typeof router>;
