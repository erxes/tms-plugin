import { PLUGIN } from '../orpc.ts';

export const BOOKING = `${PLUGIN}:booking`;
export const DEPARTURE = `${PLUGIN}:departure`;
export const TOUR = `${PLUGIN}:tour`;
export const SUPPLIER = `${PLUGIN}:supplier`;
export const RESOURCE = `${PLUGIN}:resource`;
export const CHANNEL = `${PLUGIN}:channel`;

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

export const timelineOf = (contentType: RecordType) => contentType.replace(':', '.');
