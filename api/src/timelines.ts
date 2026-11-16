import type { Permission } from '#/core.ts';

/**
 * The records with an Activity tab in erxes (manifest `timelines`, as `tms.<name>`), who may
 * see it, and the page under `/tms` each entry links to.
 */
export const TIMELINES = {
  booking: { label: 'Tour booking', permission: 'tms.booking.view', path: 'bookings' },
  departure: { label: 'Departure', permission: 'tms.tour.view', path: 'departures' },
  tour: { label: 'Tour', permission: 'tms.tour.view', path: 'tours' },
  supplier: { label: 'Supplier', permission: 'tms.tour.view', path: 'suppliers' },
  resource: { label: 'Resource', permission: 'tms.tour.view', path: 'resources' },
  channel: { label: 'Sales channel', permission: 'tms.tour.view', path: 'channels' },
} as const satisfies Record<string, { label: string; permission: Permission; path: string }>;

export type Timeline = keyof typeof TIMELINES;

const BLUE = '#2563eb';
const GREEN = '#16a34a';
const RED = '#dc2626';
const ORANGE = '#ea580c';
const GREY = '#64748b';

/**
 * What TMS publishes to core's event stream, with the label, icon and colour its timeline
 * entries get. Automations and webhooks start from these.
 */
const EVENTS = [
  ['tms.tour.created', 'Tour created', 'IconPackage', BLUE],
  ['tms.tour.updated', 'Tour changed', 'IconFileText', GREY],
  ['tms.tour.published', 'Tour published', 'IconPackage', GREEN],
  ['tms.departure.created', 'Departure created', 'IconCalendarEvent', BLUE],
  ['tms.departure.updated', 'Departure rescheduled or changed', 'IconCalendarEvent', GREY],
  ['tms.departure.capacity_changed', 'Departure capacity changed', 'IconUsers', GREY],
  ['tms.departure.cancelled', 'Departure cancelled', 'IconCalendarEvent', RED],
  ['tms.departure.started', 'Departure started', 'IconTruck', BLUE],
  ['tms.departure.completed', 'Departure completed', 'IconCalendarEvent', GREEN],
  ['tms.booking.created', 'Tour booking created', 'IconTicket', BLUE],
  ['tms.booking.updated', 'Tour booking changed', 'IconFileText', GREY],
  ['tms.booking.moved', 'Tour booking moved', 'IconCalendarEvent', ORANGE],
  ['tms.booking.confirmed', 'Tour booking confirmed', 'IconTicket', GREEN],
  ['tms.booking.cancelled', 'Tour booking cancelled', 'IconTicket', RED],
  ['tms.booking.reinstated', 'Tour booking reinstated', 'IconTicket', BLUE],
  ['tms.booking.paid', 'Tour booking paid', 'IconCash', GREEN],
  ['tms.booking.passenger_added', 'Passenger added', 'IconUserCheck', BLUE],
  ['tms.booking.passenger_removed', 'Passenger removed', 'IconUsers', ORANGE],
  ['tms.hold.created', 'Seats held', 'IconTicket', GREY],
  ['tms.hold.released', 'Held seats released', 'IconTicket', GREY],
  ['tms.resource.created', 'Resource added', 'IconBriefcase', BLUE],
  ['tms.resource.updated', 'Resource changed', 'IconFileText', GREY],
  ['tms.resource.assigned', 'Resource assigned', 'IconUserCheck', BLUE],
  ['tms.task.completed', 'Operation task completed', 'IconChecklist', GREEN],
  ['tms.cost.actual_recorded', 'Actual cost recorded', 'IconReceipt', GREY],
  ['tms.supplier.created', 'Supplier added', 'IconHeartHandshake', BLUE],
  ['tms.supplier.updated', 'Supplier changed', 'IconFileText', GREY],
  ['tms.supplier.status_changed', 'Supplier approved or deactivated', 'IconHeartHandshake', GREEN],
  ['tms.channel.created', 'Sales channel added', 'IconShoppingCart', BLUE],
  ['tms.channel.updated', 'Sales channel changed', 'IconFileText', GREY],
  ['tms.listing.published', 'Tour listed on a sales channel', 'IconShoppingCart', GREEN],
  ['tms.listing.unpublished', 'Tour taken off a sales channel', 'IconShoppingCart', GREY],
] as const;

export type EventType = (typeof EVENTS)[number][0];

/** Booking events name the booker, supplier events the supplier's company. */
const subjectOf = (type: EventType) => {
  if (type.startsWith('tms.booking.')) return 'customer' as const;

  return type.startsWith('tms.supplier.') ? ('company' as const) : undefined;
};

/** The manifest's part: the timelines, the events and how their entries look. */
export const TIMELINE_MANIFEST = {
  timelines: Object.entries(TIMELINES).map(([name, timeline]) => ({
    type: `tms.${name}`,
    label: timeline.label,
    permission: timeline.permission,
  })),
  events: EVENTS.map(([type, label]) => ({ type, label, subject: subjectOf(type) })),
  activityTypes: EVENTS.map(([type, label, icon, color]) => ({ type, label, icon, color })),
};
