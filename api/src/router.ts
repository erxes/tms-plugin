import type { RouterClient } from '@orpc/server';
import { addonProcedures } from '#/modules/addons/catalogue.ts';
import { bookingAddonProcedures } from '#/modules/addons/taken.ts';
import type { BOOKING_FILTER, BOOKING_SORTABLE } from '#/modules/bookings/bookings.ts';
import { bookingProcedures } from '#/modules/bookings/bookings.ts';
import { bookingBulk } from '#/modules/bookings/bulk.ts';
import { createProcedures } from '#/modules/bookings/create.ts';
import { holdProcedures } from '#/modules/bookings/holds.ts';
import { lifecycleProcedures } from '#/modules/bookings/lifecycle.ts';
import { passengerProcedures } from '#/modules/bookings/passengers.ts';
import { reinstateProcedures } from '#/modules/bookings/reinstate.ts';
import { scheduleProcedures } from '#/modules/bookings/scheduleEdit.ts';
import { paymentProcedures } from '#/modules/bookings/payments.ts';
import { recordPayment } from '#/modules/bookings/record.ts';
import { receiptProcedures } from '#/modules/bookings/receipts.ts';
import { costProcedures } from '#/modules/costing/costs.ts';
import { travelProcedures } from '#/modules/customers/travel.ts';
import type { DEPARTURE_FILTER, DEPARTURE_SORTABLE } from '#/modules/departures/listFields.ts';
import { departureProcedures } from '#/modules/departures/departures.ts';
import type { CHANNEL_FILTER, CHANNEL_SORTABLE } from '#/modules/distribution/channels.ts';
import { channelProcedures } from '#/modules/distribution/channels.ts';
import { listingProcedures } from '#/modules/distribution/listings.ts';
import { departureBulk } from '#/modules/departures/bulk.ts';
import { departureLifecycle } from '#/modules/departures/lifecycle.ts';
import { mtoProcedures } from '#/modules/mto/mto.ts';
import { operationProcedures } from '#/modules/operations/readiness.ts';
import { taskProcedures } from '#/modules/operations/tasks.ts';
import { priceProcedures } from '#/modules/pricing/rules.ts';
import { propertyProcedures } from '#/modules/properties/properties.ts';
import { reportProcedures } from '#/modules/reports/reports.ts';
import { roomingProcedures } from '#/modules/rooming/rooming.ts';
import { assignmentProcedures } from '#/modules/resources/assignments.ts';
import type { RESOURCE_FILTER, RESOURCE_SORTABLE } from '#/modules/resources/resources.ts';
import { resourceProcedures } from '#/modules/resources/resources.ts';
import { bookingGateways, paymentSettingsProcedures } from '#/modules/settings/payments.ts';
import { settingsProcedures } from '#/modules/settings/settings.ts';
import type { SUPPLIER_FILTER, SUPPLIER_SORTABLE } from '#/modules/suppliers/suppliers.ts';
import { supplierProcedures } from '#/modules/suppliers/suppliers.ts';
import { itineraryProcedures } from '#/modules/tours/itineraries.ts';
import { tourLifecycle } from '#/modules/tours/lifecycle.ts';
import type { TOUR_FILTER, TOUR_SORTABLE } from '#/modules/tours/tours.ts';
import { tourProcedures } from '#/modules/tours/tours.ts';
import { translationProcedures } from '#/modules/translations/translations.ts';
import { waitlistProcedures } from '#/modules/waitlist/waitlist.ts';

/** Every procedure, served at `/api/rpc/<group>/<name>`. */
export const router = {
  tours: { ...tourProcedures, ...tourLifecycle },
  itineraries: itineraryProcedures,
  translations: translationProcedures,
  departures: { ...departureProcedures, ...departureLifecycle, ...departureBulk },
  prices: priceProcedures,
  addons: addonProcedures,
  holds: holdProcedures,
  waitlist: waitlistProcedures,
  bookings: {
    ...bookingProcedures,
    ...createProcedures,
    ...lifecycleProcedures,
    ...reinstateProcedures,
    ...scheduleProcedures,
    ...bookingBulk,
  },
  passengers: passengerProcedures,
  bookingAddons: bookingAddonProcedures,
  customers: travelProcedures,
  payments: { ...paymentProcedures, gateways: bookingGateways, record: recordPayment },
  receipts: receiptProcedures,
  operations: operationProcedures,
  rooming: roomingProcedures,
  tasks: taskProcedures,
  resources: resourceProcedures,
  assignments: assignmentProcedures,
  suppliers: supplierProcedures,
  costs: costProcedures,
  reports: reportProcedures,
  channels: channelProcedures,
  listings: listingProcedures,
  settings: { ...settingsProcedures, ...paymentSettingsProcedures },
  properties: propertyProcedures,
  mto: mtoProcedures,
};

/** The typed client the UI builds (`ui/src/orpc.ts`). */
export type Client = RouterClient<typeof router>;

export type FilterPaths = {
  bookings: keyof typeof BOOKING_FILTER;
  departures: keyof typeof DEPARTURE_FILTER;
  tours: keyof typeof TOUR_FILTER;
  suppliers: keyof typeof SUPPLIER_FILTER;
  resources: keyof typeof RESOURCE_FILTER;
  channels: keyof typeof CHANNEL_FILTER;
};

export type SortKeys = {
  bookings: (typeof BOOKING_SORTABLE)[number];
  departures: (typeof DEPARTURE_SORTABLE)[number];
  tours: (typeof TOUR_SORTABLE)[number];
  suppliers: (typeof SUPPLIER_SORTABLE)[number];
  resources: (typeof RESOURCE_SORTABLE)[number];
  channels: (typeof CHANNEL_SORTABLE)[number];
};
