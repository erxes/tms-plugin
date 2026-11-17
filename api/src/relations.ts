import type { PluginManifest } from '@erxes/core-contract';
import type { Permission } from '#/core.ts';

/**
 * What core's customer filter reads from Tours (the manifest's `relations`): the bookings a
 * customer made and the trips they travelled on, from the views of
 * `drizzle/0011_customer_relations.sql`. Core counts them and measures the fields each names:
 * "Bookings: count ≥ 2 where Status is Completed", "Trips: last departure over a year ago".
 * Choices are the views' labels; money is in the booking currency's smallest unit, so a
 * filter on it narrows by Currency when tours sell in more than one.
 */

const BOOKING_STATUS = [
  'Pending',
  'On hold',
  'Confirmed',
  'In progress',
  'Completed',
  'Cancelled',
  'No show',
];

/** Bookings and their passengers, as `tms.booking.view` shows them. */
const SEES_BOOKINGS: Permission = 'tms.booking.view';

const TOUR = [
  { key: 'product', label: 'Tour product', type: 'product' },
  { key: 'tour', label: 'Tour', type: 'text' },
  { key: 'destination', label: 'Destination', type: 'text' },
] as const;

export const RELATIONS = [
  {
    key: 'bookings',
    contentType: 'customer',
    label: 'Tour bookings',
    view: 'tms_customer_bookings',
    permission: SEES_BOOKINGS,
    fields: [
      ...TOUR,
      { key: 'status', label: 'Status', type: 'select', options: BOOKING_STATUS },
      {
        key: 'channel',
        label: 'Channel',
        type: 'select',
        options: ['Direct', 'Agent', 'Website', 'API'],
      },
      { key: 'passengers', label: 'Passengers', type: 'number', measures: ['sum', 'max'] },
      {
        key: 'total',
        label: 'Total',
        type: 'number',
        money: true,
        measures: ['sum', 'avg', 'max'],
      },
      { key: 'paid', label: 'Paid', type: 'number', money: true, measures: ['sum'] },
      { key: 'currency', label: 'Currency', type: 'text' },
      { key: 'departs_on', label: 'Departure', type: 'date', measures: ['min', 'max'] },
      { key: 'booked_at', label: 'Booked', type: 'date', measures: ['max'] },
    ],
  },
  {
    key: 'trips',
    contentType: 'customer',
    label: 'Tour trips',
    view: 'tms_customer_trips',
    permission: SEES_BOOKINGS,
    fields: [
      ...TOUR,
      { key: 'status', label: 'Booking status', type: 'select', options: BOOKING_STATUS },
      {
        key: 'attendance',
        label: 'Attendance',
        type: 'select',
        options: ['Expected', 'Checked in', 'No show'],
      },
      { key: 'departs_on', label: 'Departure', type: 'date', measures: ['min', 'max'] },
    ],
  },
] satisfies NonNullable<PluginManifest['relations']>;
