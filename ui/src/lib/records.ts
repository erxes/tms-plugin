import { PLUGIN } from '~/orpc.ts';

export const BOOKING = `${PLUGIN}:booking` as const;
export const DEPARTURE = `${PLUGIN}:departure` as const;
export const TOUR = `${PLUGIN}:tour` as const;
export const ADDON_LIBRARY = `${PLUGIN}:addon_library` as const;
export const DESTINATION = `${PLUGIN}:destination` as const;
export const TOUR_CATEGORY = `${PLUGIN}:tour_category` as const;
export const SUPPLIER = `${PLUGIN}:supplier` as const;
export const RESOURCE = `${PLUGIN}:resource` as const;
export const CHANNEL = `${PLUGIN}:channel` as const;
export const ENQUIRY = `${PLUGIN}:enquiry` as const;
export const MTO_JOB = `${PLUGIN}:mto_job` as const;
export const PROMOTION = `${PLUGIN}:promotion` as const;
export const QUOTATION = `${PLUGIN}:quotation` as const;
export const WAITLIST = `${PLUGIN}:waitlist` as const;
export const HOLD = `${PLUGIN}:hold` as const;
export const PAYMENT = `${PLUGIN}:payment` as const;
export const PRICE = `${PLUGIN}:price` as const;
export const TOUR_ADDON = `${PLUGIN}:tour_addon` as const;
export const SUPPLIER_SERVICE = `${PLUGIN}:supplier_service` as const;

export const LIST_PATHS = {
  [BOOKING]: 'bookings',
  [DEPARTURE]: 'departures',
  [TOUR]: 'tours',
  [ADDON_LIBRARY]: 'settings/addons',
  [DESTINATION]: 'settings/destinations',
  [TOUR_CATEGORY]: 'settings/categories',
  [SUPPLIER]: 'suppliers',
  [RESOURCE]: 'resources',
  [CHANNEL]: 'channels',
  [ENQUIRY]: 'enquiries',
  [MTO_JOB]: 'mto/jobs',
  [PROMOTION]: 'settings/promotions',
  [QUOTATION]: 'quotations',
  [WAITLIST]: 'waitlist',
  [HOLD]: 'holds',
  [PAYMENT]: 'payments',
  // A tour's own records: opened at their own address, listed only in their tour.
  [PRICE]: 'prices',
  [TOUR_ADDON]: 'tour-addons',
  // A supplier's service, likewise.
  [SUPPLIER_SERVICE]: 'supplier-services',
};

export type RecordType = keyof typeof LIST_PATHS;

export const detailPath = (contentType: RecordType) => (id: string) =>
  `/${PLUGIN}/${LIST_PATHS[contentType]}/${encodeURIComponent(id)}`;

export const timelineOf = (contentType: RecordType) => contentType.replace(':', '.');
