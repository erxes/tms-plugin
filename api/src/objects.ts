import type { PluginManifest } from '@erxes/core-contract';

export const OBJECTS = [
  {
    type: 'tms.booking',
    label: 'Bookings',
    singularLabel: 'Booking',
    permission: 'tms.booking.view',
    updatePermission: 'tms.booking.manage',
    view: 'tms_booking_fields',
  },
  {
    type: 'tms.departure',
    label: 'Departures',
    singularLabel: 'Departure',
    permission: 'tms.tour.view',
    updatePermission: 'tms.departure.manage',
    view: 'tms_departure_fields',
  },
  {
    type: 'tms.tour',
    label: 'Tours',
    singularLabel: 'Tour',
    permission: 'tms.tour.view',
    updatePermission: 'tms.tour.manage',
    view: 'tms_tour_fields',
  },
  {
    type: 'tms.supplier',
    label: 'Suppliers',
    singularLabel: 'Supplier',
    permission: 'tms.tour.view',
    updatePermission: 'tms.supplier.manage',
    view: 'tms_supplier_fields',
  },
  {
    type: 'tms.resource',
    label: 'Resources',
    singularLabel: 'Resource',
    permission: 'tms.tour.view',
    updatePermission: 'tms.resource.manage',
    view: 'tms_resource_fields',
  },
  {
    type: 'tms.channel',
    label: 'Channels',
    singularLabel: 'Channel',
    permission: 'tms.tour.view',
    updatePermission: 'tms.channel.manage',
    view: 'tms_channel_fields',
  },
] satisfies NonNullable<PluginManifest['objects']>;
