import { PLUGIN } from '../orpc.ts';

/**
 * The records core's side panel opens (`CONFIG.recordTypes`):
 * `useOpenRecord().open({ contentType: BOOKING, contentId })`.
 */
export const BOOKING = `${PLUGIN}:booking`;
export const DEPARTURE = `${PLUGIN}:departure`;
export const TOUR = `${PLUGIN}:tour`;
export const SUPPLIER = `${PLUGIN}:supplier`;
export const RESOURCE = `${PLUGIN}:resource`;
export const CHANNEL = `${PLUGIN}:channel`;

/** Each record's list, under which its own page (`detailPath`) sits. */
export const LIST_PATHS = {
  [BOOKING]: 'bookings',
  [DEPARTURE]: 'departures',
  [TOUR]: 'tours',
  [SUPPLIER]: 'suppliers',
  [RESOURCE]: 'resources',
  [CHANNEL]: 'channels',
};

export type RecordType = keyof typeof LIST_PATHS;

export const detailPath = (contentType: RecordType) => (id: string) =>
  `/${PLUGIN}/${LIST_PATHS[contentType]}/${encodeURIComponent(id)}`;

/** The manifest `timelines` type core's Activity tab shows: `tms.booking`. */
export const timelineOf = (contentType: RecordType) => contentType.replace(':', '.');
