import type { DataField } from '@erxes/core-contract';
import { eventRecordLabel } from '#/lib/event-labels.ts';
import type { RecordType } from '#/automations.ts';
import type { Permission } from '#/core.ts';

export const TIMELINES = {
  booking: { label: 'Tour booking', permission: 'tms.booking.view', path: 'bookings' },
  departure: { label: 'Departure', permission: 'tms.tour.view', path: 'departures' },
  tour: { label: 'Tour', permission: 'tms.tour.view', path: 'tours' },
  supplier: { label: 'Supplier', permission: 'tms.tour.view', path: 'suppliers' },
  resource: { label: 'Resource', permission: 'tms.tour.view', path: 'resources' },
  channel: { label: 'Sales channel', permission: 'tms.tour.view', path: 'channels' },
  enquiry: { label: 'Enquiry', permission: 'tms.enquiry.view', path: 'enquiries' },
} as const satisfies Record<string, { label: string; permission: Permission; path: string }>;

export type Timeline = keyof typeof TIMELINES;

const BLUE = '#2563eb';
const GREEN = '#16a34a';
const RED = '#dc2626';
const ORANGE = '#ea580c';
const GREY = '#64748b';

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
  ['tms.booking.cancellation_requested', 'Cancellation requested', 'IconTicket', ORANGE],
  ['tms.booking.cancellation_declined', 'Cancellation request declined', 'IconTicket', GREY],
  ['tms.booking.reinstated', 'Tour booking reinstated', 'IconTicket', BLUE],
  ['tms.booking.payment_received', 'Tour booking payment received', 'IconCash', GREEN],
  ['tms.booking.paid', 'Tour booking paid', 'IconCash', GREEN],
  ['tms.booking.refunded', 'Tour booking refunded', 'IconCash', ORANGE],
  ['tms.booking.passenger_added', 'Passenger added', 'IconUserCheck', BLUE],
  ['tms.booking.passenger_removed', 'Passenger removed', 'IconUsers', ORANGE],
  ['tms.hold.created', 'Seats held', 'IconTicket', GREY],
  ['tms.hold.released', 'Held seats released', 'IconTicket', GREY],
  ['tms.waitlist.joined', 'Joined a departure waitlist', 'IconUsers', BLUE],
  ['tms.waitlist.offered', 'Waitlist seats offered', 'IconTicket', GREEN],
  ['tms.resource.created', 'Resource added', 'IconBriefcase', BLUE],
  ['tms.resource.updated', 'Resource changed', 'IconFileText', GREY],
  [
    'tms.resource.unavailability_changed',
    'Resource unavailability changed',
    'IconCalendarOff',
    ORANGE,
  ],
  ['tms.resource.assigned', 'Resource assigned', 'IconUserCheck', BLUE],
  ['tms.task.assigned', 'Operation task assigned', 'IconUserCheck', BLUE],
  ['tms.task.completed', 'Operation task completed', 'IconChecklist', GREEN],
  ['tms.cost.actual_recorded', 'Actual cost recorded', 'IconReceipt', GREY],
  ['tms.supplier.created', 'Supplier added', 'IconHeartHandshake', BLUE],
  ['tms.supplier.updated', 'Supplier changed', 'IconFileText', GREY],
  ['tms.supplier.status_changed', 'Supplier approved or deactivated', 'IconHeartHandshake', GREEN],
  ['tms.channel.created', 'Sales channel added', 'IconShoppingCart', BLUE],
  ['tms.channel.updated', 'Sales channel changed', 'IconFileText', GREY],
  ['tms.listing.published', 'Tour listed on a sales channel', 'IconShoppingCart', GREEN],
  ['tms.listing.unpublished', 'Tour taken off a sales channel', 'IconShoppingCart', GREY],
  ['tms.enquiry.created', 'Enquiry received', 'IconMessageQuestion', BLUE],
  ['tms.enquiry.updated', 'Enquiry changed', 'IconFileText', GREY],
  ['tms.enquiry.status_changed', 'Enquiry status changed', 'IconMessageQuestion', ORANGE],
  ['tms.quotation.issued', 'Quotation issued', 'IconFileInvoice', BLUE],
  ['tms.quotation.accepted', 'Quotation accepted', 'IconFileCheck', GREEN],
  ['tms.quotation.declined', 'Quotation declined', 'IconFileX', RED],
  ['tms.quotation.expired', 'Quotation expired', 'IconFileX', GREY],
  ['tms.quotation.superseded', 'Quotation revised', 'IconFileText', GREY],
  ['tms.quotation.not_selected', 'Quotation not selected', 'IconFileText', GREY],
  ['tms.quotation.booked', 'Quotation booked', 'IconTicket', GREEN],
  ['tms.quotation.departure_planned', 'FIT departure plan reviewed', 'IconTicket', GREEN],
] as const;

export type EventType = (typeof EVENTS)[number][0];

/** The TMS record an id field holds, so automations offer a picker for it. */
const RECORD_OF: Record<string, RecordType> = {
  tourId: 'tour',
  departureId: 'departure',
  fromDepartureId: 'departure',
  toDepartureId: 'departure',
  bookingId: 'booking',
  passengerId: 'passenger',
  holdId: 'hold',
  channelId: 'channel',
  listingId: 'listing',
  resourceId: 'resource',
  assignmentId: 'assignment',
  taskId: 'task',
  costId: 'cost',
  supplierId: 'supplier',
  enquiryId: 'enquiry',
  quotationId: 'quotation',
  waitlistId: 'waitlist',
};

const field = (key: string, label: string, type: DataField['type'] = 'text'): DataField => {
  const recordType = RECORD_OF[key];

  return recordType ? { key, label, type, recordType } : { key, label, type };
};

const TOUR = field('tourId', 'Tour');
const DEPARTURE = field('departureId', 'Departure');
const BOOKING = field('bookingId', 'Booking');
const NUMBER = field('number', 'Booking number');
const CHANNEL = field('channelId', 'Sales channel');
const HOLD = field('holdId', 'Hold');
const RESOURCE = field('resourceId', 'Resource');
const SUPPLIER = field('supplierId', 'Supplier');
const TASK = field('taskId', 'Task');
const CODE = field('code', 'Code');
const NAME = field('name', 'Name');
const STATUS = field('status', 'Status');
const TITLE = field('title', 'Title');
const RESOURCE_TYPE = field('type', 'Resource type');
const REASON = field('reason', 'Reason');
const CURRENCY = field('currency', 'Currency');
const START = field('startDate', 'Start date', 'date');
const PASSENGERS = field('passengers', 'Passengers', 'number');
const TOTAL = field('total', 'Total', 'number');
const PAID = field('paid', 'Paid', 'number');
const REFUNDED = field('refunded', 'Refunded', 'number');
const AMOUNT = field('amount', 'Amount', 'number');
const ACTIVE = field('active', 'Active', 'boolean');
const CHANGED = field('changed', 'Changed fields', 'list');

const ENQUIRY = field('enquiryId', 'Enquiry');
const ENQUIRY_NUMBER = field('enquiryNumber', 'Enquiry number', 'number');
const ENQUIRY_FIELDS = [ENQUIRY, ENQUIRY_NUMBER, STATUS];

const QUOTATION_FIELDS = [
  ENQUIRY,
  ENQUIRY_NUMBER,
  field('quotationId', 'Quotation'),
  field('option', 'Option', 'number'),
  field('version', 'Version', 'number'),
  TOTAL,
  CURRENCY,
  REASON,
];

const TOUR_FIELDS = [TOUR, CODE, NAME];
const DEPARTURE_FIELDS = [DEPARTURE, TOUR, START];

const PASSENGER_FIELDS = [
  BOOKING,
  field('passengerId', 'Passenger'),
  field('customerId', 'Passenger customer'),
  DEPARTURE,
];

const HOLD_FIELDS = [HOLD, DEPARTURE, CHANNEL, field('seats', 'Seats', 'number')];

const WAITLIST_FIELDS = [
  field('waitlistId', 'Waitlist entry'),
  DEPARTURE,
  CHANNEL,
  field('seats', 'Seats', 'number'),
];

const SUPPLIER_FIELDS = [SUPPLIER, field('companyId', 'Company'), STATUS];

const LISTING_FIELDS = [
  field('listingId', 'Listing'),
  CHANNEL,
  TOUR,
  DEPARTURE,
  field('externalProductId', 'Channel product'),
];

const EVENT_FIELDS = {
  'tms.tour.created': [...TOUR_FIELDS, STATUS, CHANGED],
  'tms.tour.updated': [...TOUR_FIELDS, STATUS, CHANGED],
  'tms.tour.published': [...TOUR_FIELDS, field('version', 'Version', 'number')],
  'tms.departure.created': [...DEPARTURE_FIELDS, field('capacity', 'Seats', 'number')],
  'tms.departure.updated': [
    DEPARTURE,
    TOUR,
    field('fromStartDate', 'Old start date', 'date'),
    field('fromEndDate', 'Old end date', 'date'),
    field('toStartDate', 'New start date', 'date'),
    field('toEndDate', 'New end date', 'date'),
    field('rescheduled', 'Rescheduled', 'boolean'),
    field('movedAssignments', 'Moved assignments', 'number'),
  ],
  'tms.departure.capacity_changed': [
    DEPARTURE,
    field('from', 'Old seats', 'number'),
    field('to', 'New seats', 'number'),
  ],
  'tms.departure.cancelled': [
    ...DEPARTURE_FIELDS,
    REASON,
    field('bookings', 'Cancelled bookings', 'number'),
  ],
  'tms.departure.started': [...DEPARTURE_FIELDS, PASSENGERS],
  'tms.departure.completed': DEPARTURE_FIELDS,
  'tms.booking.created': [BOOKING, NUMBER, TOUR, DEPARTURE, CHANNEL, PASSENGERS, TOTAL, CURRENCY],
  'tms.booking.updated': [BOOKING, NUMBER, CHANGED],
  'tms.booking.moved': [
    BOOKING,
    NUMBER,
    field('fromDepartureId', 'Old departure'),
    field('toDepartureId', 'New departure'),
  ],
  'tms.booking.confirmed': [BOOKING, NUMBER, DEPARTURE, PASSENGERS, TOTAL, CURRENCY],
  'tms.booking.cancelled': [
    BOOKING,
    NUMBER,
    DEPARTURE,
    REASON,
    PAID,
    field('refundPercent', 'Refund %', 'number'),
  ],
  'tms.booking.cancellation_requested': [
    BOOKING,
    NUMBER,
    REASON,
    field('estimatedRefund', 'Estimated refund', 'number'),
  ],
  'tms.booking.cancellation_declined': [BOOKING, NUMBER, field('note', 'Note')],
  'tms.booking.reinstated': [BOOKING, NUMBER, DEPARTURE, CHANNEL, PASSENGERS],
  'tms.booking.payment_received': [BOOKING, NUMBER, AMOUNT, PAID, CURRENCY],
  'tms.booking.paid': [BOOKING, NUMBER, PAID, CURRENCY],
  'tms.booking.refunded': [BOOKING, NUMBER, AMOUNT, REFUNDED, CURRENCY],
  'tms.booking.passenger_added': PASSENGER_FIELDS,
  'tms.booking.passenger_removed': PASSENGER_FIELDS,
  'tms.hold.created': [...HOLD_FIELDS, field('expiresAt', 'Expires', 'date')],
  'tms.hold.released': [...HOLD_FIELDS, field('lapsed', 'Lapsed', 'boolean')],
  'tms.waitlist.joined': WAITLIST_FIELDS,
  'tms.waitlist.offered': [...WAITLIST_FIELDS, HOLD, field('expiresAt', 'Expires', 'date')],
  'tms.resource.created': [RESOURCE, RESOURCE_TYPE, NAME],
  'tms.resource.updated': [RESOURCE, RESOURCE_TYPE, NAME, CHANGED],
  'tms.resource.unavailability_changed': [
    RESOURCE,
    STATUS,
    field('kind', 'Kind'),
    field('startsAt', 'From', 'date'),
    field('endsAt', 'Until', 'date'),
  ],
  'tms.resource.assigned': [
    field('assignmentId', 'Assignment'),
    DEPARTURE,
    RESOURCE,
    RESOURCE_TYPE,
    field('userId', 'Staff member', 'member'),
  ],
  'tms.task.assigned': [TASK, DEPARTURE, TITLE, field('assigneeUserId', 'Assignee', 'member')],
  'tms.task.completed': [TASK, DEPARTURE, TITLE, field('kind', 'Task type')],
  // No amounts: anyone who sees the departure sees its timeline, and costs need tms.cost.view.
  'tms.cost.actual_recorded': [field('costId', 'Cost'), DEPARTURE, field('category', 'Category')],
  'tms.supplier.created': SUPPLIER_FIELDS,
  'tms.supplier.updated': SUPPLIER_FIELDS,
  'tms.supplier.status_changed': SUPPLIER_FIELDS,
  'tms.channel.created': [CHANNEL, NAME, ACTIVE],
  'tms.channel.updated': [CHANNEL, NAME, ACTIVE, CHANGED],
  'tms.listing.published': LISTING_FIELDS,
  'tms.listing.unpublished': LISTING_FIELDS,
  'tms.enquiry.created': [...ENQUIRY_FIELDS, field('market', 'Market')],
  'tms.enquiry.updated': [...ENQUIRY_FIELDS, CHANGED],
  'tms.enquiry.status_changed': [...ENQUIRY_FIELDS, field('from', 'Old status'), REASON],
  'tms.quotation.issued': QUOTATION_FIELDS,
  'tms.quotation.accepted': QUOTATION_FIELDS,
  'tms.quotation.declined': QUOTATION_FIELDS,
  'tms.quotation.expired': QUOTATION_FIELDS,
  'tms.quotation.superseded': QUOTATION_FIELDS,
  'tms.quotation.not_selected': QUOTATION_FIELDS,
  'tms.quotation.booked': [...QUOTATION_FIELDS, BOOKING, NUMBER, TOUR, DEPARTURE],
  'tms.quotation.departure_planned': [
    ENQUIRY,
    field('quotationId', 'Quotation'),
    BOOKING,
    DEPARTURE,
  ],
} satisfies Record<EventType, DataField[]>;

export type PayloadOf<Type extends EventType> = Record<
  (typeof EVENT_FIELDS)[Type][number]['key'],
  unknown
>;

const subjectOf = (type: EventType) => {
  if (/^tms\.(booking|enquiry|quotation|waitlist)\./.test(type)) return 'customer' as const;

  return type.startsWith('tms.supplier.') ? ('company' as const) : undefined;
};

export const TIMELINE_MANIFEST = {
  timelines: Object.entries(TIMELINES).map(([name, timeline]) => ({
    type: `tms.${name}`,
    label: timeline.label,
    permission: timeline.permission,
    ...(name === 'tour' || name === 'departure' ? { recordAccess: true } : {}),
  })),
  events: EVENTS.map(([type, label]) => ({
    type,
    label,
    subject: subjectOf(type),
    record: eventRecordLabel(type),
    fields: EVENT_FIELDS[type],
  })),
  activityTypes: EVENTS.map(([type, label, icon, color]) => ({ type, label, icon, color })),
};
