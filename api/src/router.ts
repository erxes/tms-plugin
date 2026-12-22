import { departureSeats } from '#/modules/departures/seats.ts';
import type { RouterClient } from '@orpc/server';
import { addonProcedures } from '#/modules/addons/catalogue.ts';
import {
  type ADDON_LIBRARY_FILTER,
  type ADDON_LIBRARY_SORTABLE,
  addonLibraryProcedures,
} from '#/modules/addons/library.ts';
import { bookingAddonProcedures } from '#/modules/addons/taken.ts';
import type { BOOKING_FILTER, BOOKING_SORTABLE } from '#/modules/bookings/bookings.ts';
import type { publicRouter } from '#/public/router.ts';
import { bookingProcedures } from '#/modules/bookings/bookings.ts';
import { bookingBulk } from '#/modules/bookings/bulk.ts';
import { createProcedures } from '#/modules/bookings/create.ts';
import { recoveryProcedures } from '#/modules/bookings/recovery.ts';
import { guestKeyProcedures } from '#/modules/bookings/guestKeys.ts';
import { holdProcedures } from '#/modules/bookings/holds.ts';
import { type HOLD_FILTER, type HOLD_SORTABLE, holdList } from '#/modules/bookings/holdList.ts';
import { promotionProcedures } from '#/modules/promotions/promotions.ts';
import type { PROMOTION_SORTABLE, promotionFilter } from '#/modules/promotions/model.ts';
import type { PLACE_SORTABLE, placeFilter } from '#/modules/places/model.ts';
import { destinationProcedures, tourCategoryProcedures } from '#/modules/places/places.ts';
import { lifecycleProcedures } from '#/modules/bookings/lifecycle.ts';
import { passengerProcedures } from '#/modules/bookings/passengers.ts';
import { cancellationRequestProcedures } from '#/modules/bookings/cancellationRequests.ts';
import { reinstateProcedures } from '#/modules/bookings/reinstate.ts';
import { scheduleProcedures } from '#/modules/bookings/scheduleEdit.ts';
import type { PAYMENT_FILTER, PAYMENT_SORTABLE } from '#/modules/bookings/paymentList.ts';
import { paymentList } from '#/modules/bookings/paymentList.ts';
import { paymentProcedures } from '#/modules/bookings/payments.ts';
import { refundProcedures } from '#/modules/bookings/refundPayment.ts';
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
import { payableProcedures } from '#/modules/payables/payables.ts';
import { priceProcedures } from '#/modules/pricing/rules.ts';
import { propertyProcedures } from '#/modules/properties/properties.ts';
import { reportProcedures } from '#/modules/reports/reports.ts';
import { roomingProcedures } from '#/modules/rooming/rooming.ts';
import { availabilityProcedures } from '#/modules/resources/availability.ts';
import { assignmentProcedures } from '#/modules/resources/assignments.ts';
import type { RESOURCE_FILTER, RESOURCE_SORTABLE } from '#/modules/resources/resources.ts';
import { resourceProcedures } from '#/modules/resources/resources.ts';
import { bookingGateways, paymentSettingsProcedures } from '#/modules/settings/payments.ts';
import { settingsProcedures } from '#/modules/settings/settings.ts';
import type { SUPPLIER_FILTER, SUPPLIER_SORTABLE } from '#/modules/suppliers/suppliers.ts';
import { commitmentReads } from '#/modules/suppliers/commitment-reads.ts';
import { commitmentWrites } from '#/modules/suppliers/commitments.ts';
import { supplierProcedures } from '#/modules/suppliers/suppliers.ts';
import { tourContentProcedures } from '#/modules/tours/content.ts';
import { templateProcedures } from '#/modules/tours/templates.ts';
import { itineraryProcedures } from '#/modules/tours/itineraries.ts';
import { mediaProcedures } from '#/modules/tours/media.ts';
import { productPhotoProcedures } from '#/modules/tours/productPhotos.ts';
import { dayMediaProcedures } from '#/modules/tours/dayMedia.ts';
import { publicationProcedures } from '#/modules/tours/publication.ts';
import { tourLifecycle } from '#/modules/tours/lifecycle.ts';
import type { TOUR_FILTER, TOUR_SORTABLE } from '#/modules/tours/list.ts';
import { tourList } from '#/modules/tours/list.ts';
import { tourProcedures } from '#/modules/tours/tours.ts';
import { enquiryChanges } from '#/modules/enquiries/enquiries.ts';
import type { ENQUIRY_FILTER, ENQUIRY_SORTABLE } from '#/modules/enquiries/model.ts';
import { enquiryReads } from '#/modules/enquiries/model.ts';
import { quotationConvert } from '#/modules/quotations/convert.ts';
import { quotationPlanProcedures } from '#/modules/quotations/plan.ts';
import { quotationDrafts } from '#/modules/quotations/drafts.ts';
import { quotationLifecycle } from '#/modules/quotations/lifecycle.ts';
import { quotationLineProcedures } from '#/modules/quotations/lines.ts';
import { quotationReads } from '#/modules/quotations/model.ts';
import {
  type QUOTATION_FILTER,
  type QUOTATION_SORTABLE,
  quotationList,
} from '#/modules/quotations/listAll.ts';
import { websiteProcedures } from '#/modules/website/website.ts';
import { translationProcedures } from '#/modules/translations/translations.ts';
import { waitlistProcedures } from '#/modules/waitlist/waitlist.ts';
import {
  type WAITLIST_FILTER,
  type WAITLIST_SORTABLE,
  waitlistList,
} from '#/modules/waitlist/listAll.ts';

/** Every procedure, served at `/api/rpc/<group>/<name>`. */
export const router = {
  tours: {
    ...tourList,
    ...tourProcedures,
    ...tourLifecycle,
    ...publicationProcedures,
  },
  itineraries: itineraryProcedures,
  itineraryTemplates: templateProcedures,
  translations: translationProcedures,
  tourContent: tourContentProcedures,
  media: { ...mediaProcedures, ...productPhotoProcedures },
  dayMedia: dayMediaProcedures,
  departures: {
    ...departureProcedures,
    ...departureSeats,
    ...departureLifecycle,
    ...departureBulk,
  },
  prices: priceProcedures,
  addons: addonProcedures,
  addonLibrary: addonLibraryProcedures,
  destinations: destinationProcedures,
  tourCategories: tourCategoryProcedures,
  holds: { ...holdProcedures, ...holdList },
  waitlist: { ...waitlistProcedures, ...waitlistList },
  bookings: {
    ...bookingProcedures,
    ...createProcedures,
    ...lifecycleProcedures,
    ...reinstateProcedures,
    ...guestKeyProcedures,
    ...recoveryProcedures,
    ...scheduleProcedures,
    ...bookingBulk,
  },
  passengers: passengerProcedures,
  bookingAddons: bookingAddonProcedures,
  cancellationRequests: cancellationRequestProcedures,
  customers: travelProcedures,
  payments: {
    ...paymentProcedures,
    ...paymentList,
    ...refundProcedures,
    gateways: bookingGateways,
    record: recordPayment,
  },
  receipts: receiptProcedures,
  promotions: promotionProcedures,
  operations: operationProcedures,
  rooming: roomingProcedures,
  tasks: taskProcedures,
  resources: resourceProcedures,
  resourceUnavailability: availabilityProcedures,
  assignments: assignmentProcedures,
  suppliers: supplierProcedures,
  supplierCommitments: { ...commitmentWrites, ...commitmentReads },
  costs: costProcedures,
  supplierPayables: payableProcedures,
  reports: reportProcedures,
  channels: channelProcedures,
  website: websiteProcedures,
  listings: listingProcedures,
  settings: { ...settingsProcedures, ...paymentSettingsProcedures },
  properties: propertyProcedures,
  enquiries: { ...enquiryReads, ...enquiryChanges },
  quotations: {
    ...quotationReads,
    ...quotationList,
    ...quotationDrafts,
    ...quotationLineProcedures,
    ...quotationLifecycle,
    ...quotationConvert,
    ...quotationPlanProcedures,
  },
  mto: mtoProcedures,
};

/** The typed client the UI builds (`ui/src/orpc.ts`). */
export type Client = RouterClient<typeof router>;

/** The portal API (`/portal/v1`), typed for clients that call it over HTTP, such as site/. */
export type PortalClient = RouterClient<typeof publicRouter>;

export type FilterPaths = {
  bookings: keyof typeof BOOKING_FILTER;
  departures: keyof typeof DEPARTURE_FILTER;
  tours: keyof typeof TOUR_FILTER;
  suppliers: keyof typeof SUPPLIER_FILTER;
  resources: keyof typeof RESOURCE_FILTER;
  channels: keyof typeof CHANNEL_FILTER;
  enquiries: keyof typeof ENQUIRY_FILTER;
  promotions: keyof ReturnType<typeof promotionFilter>;
  addonLibrary: keyof typeof ADDON_LIBRARY_FILTER;
  destinations: keyof ReturnType<typeof placeFilter>;
  tourCategories: keyof ReturnType<typeof placeFilter>;
  quotations: keyof typeof QUOTATION_FILTER;
  waitlist: keyof typeof WAITLIST_FILTER;
  holds: keyof typeof HOLD_FILTER;
  payments: keyof typeof PAYMENT_FILTER;
};

export type SortKeys = {
  bookings: (typeof BOOKING_SORTABLE)[number];
  departures: (typeof DEPARTURE_SORTABLE)[number];
  tours: (typeof TOUR_SORTABLE)[number];
  suppliers: (typeof SUPPLIER_SORTABLE)[number];
  resources: (typeof RESOURCE_SORTABLE)[number];
  channels: (typeof CHANNEL_SORTABLE)[number];
  enquiries: (typeof ENQUIRY_SORTABLE)[number];
  quotations: (typeof QUOTATION_SORTABLE)[number];
  payments: (typeof PAYMENT_SORTABLE)[number];
  promotions: (typeof PROMOTION_SORTABLE)[number];
  addonLibrary: (typeof ADDON_LIBRARY_SORTABLE)[number];
  destinations: (typeof PLACE_SORTABLE)[number];
  tourCategories: (typeof PLACE_SORTABLE)[number];
  waitlist: (typeof WAITLIST_SORTABLE)[number];
  holds: (typeof HOLD_SORTABLE)[number];
};
