import { type Icon, IconCategory, IconMapPin } from '@tabler/icons-react';
import type { Outputs } from '~/lib/api.ts';
import { DESTINATION, TOUR_CATEGORY } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

/** A destination or a tour category: the same record, kept in two lists. */
export type Place = Outputs['destinations']['get'];

/** What tells the two lists apart; the English words are translation keys. */
export interface PlaceKind {
  recordType: typeof DESTINATION | typeof TOUR_CATEGORY;
  api: typeof orpc.destinations;
  /** The list's name for its saved views and display. */
  name: string;
  icon: Icon;
  title: string;
  one: string;
  allLabel: string;
  newLabel: string;
  /** A picker's search box. */
  search: string;
  /** A single picker's first row, which picks none. */
  none: string;
  create: string;
  emptyTitle: string;
  emptyText: string;
  records: string;
}

export const DESTINATIONS: PlaceKind = {
  recordType: DESTINATION,
  api: orpc.destinations,
  name: 'destinations',
  icon: IconMapPin,
  title: 'Destinations',
  one: 'Destination',
  allLabel: 'All destinations',
  newLabel: 'New destination',
  search: 'Search destinations',
  none: 'No destination',
  create: 'Create destination',
  emptyTitle: 'No destinations yet',
  emptyText: 'Add the places your tours go, with a picture and a few words for your website.',
  records: 'destinations',
};

export const CATEGORIES: PlaceKind = {
  recordType: TOUR_CATEGORY,
  api: orpc.tourCategories,
  name: 'tour-categories',
  icon: IconCategory,
  title: 'Tour categories',
  one: 'Tour category',
  allLabel: 'All tour categories',
  newLabel: 'New tour category',
  search: 'Search categories',
  none: 'No category',
  create: 'Create tour category',
  emptyTitle: 'No tour categories yet',
  emptyText: 'Add the kinds of tour you sell, with a picture and a few words for your website.',
  records: 'tour categories',
};
