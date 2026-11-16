import type { PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import { config, PLUGIN } from '#/config.ts';

/**
 * Core, called as this plugin: `core.forOrg(orgId).payments.createInvoice(...)`.
 * Tokens last 15 minutes and carry the scopes the organisation granted.
 * Call core from the API only, outside request transactions.
 */
export const core = createCoreClient({
  coreUrl: config.coreUrl,
  plugin: PLUGIN,
  clientSecret: config.pluginSecret,
});

export const LINK_JOB = 'core.link';

/** The actions members can be granted in core's roles. */
export const PERMISSIONS = {
  view: 'tms.tour.view',
  tourManage: 'tms.tour.manage',
  tourPublish: 'tms.tour.publish',
  departureManage: 'tms.departure.manage',
  departureCancel: 'tms.departure.cancel',
  priceManage: 'tms.price.manage',
  bookingView: 'tms.booking.view',
  bookingManage: 'tms.booking.manage',
  bookingConfirm: 'tms.booking.confirm',
  bookingCancel: 'tms.booking.cancel',
  priceOverride: 'tms.booking.price_override',
  passengerPersonal: 'tms.passenger.personal',
  paymentManage: 'tms.payment.manage',
  operationManage: 'tms.operation.manage',
  resourceManage: 'tms.resource.manage',
  supplierManage: 'tms.supplier.manage',
  supplierApprove: 'tms.supplier.approve',
  costView: 'tms.cost.view',
  costManage: 'tms.cost.manage',
  costApprove: 'tms.cost.approve',
  settingsManage: 'tms.settings.manage',
  channelManage: 'tms.channel.manage',
  channelPublish: 'tms.channel.publish',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const GROUP = 'Tours';

const permission = (action: Permission, label: string, description?: string) => ({
  action,
  label,
  description,
  group: GROUP,
});

/** What TMS publishes to core's event stream: automations and webhooks start from these. */
const EVENTS = [
  ['tms.tour.created', 'Tour created'],
  ['tms.tour.updated', 'Tour changed'],
  ['tms.tour.published', 'Tour published'],
  ['tms.departure.created', 'Departure created'],
  ['tms.departure.updated', 'Departure rescheduled or changed'],
  ['tms.departure.capacity_changed', 'Departure capacity changed'],
  ['tms.departure.cancelled', 'Departure cancelled'],
  ['tms.departure.started', 'Departure started'],
  ['tms.departure.completed', 'Departure completed'],
  ['tms.booking.created', 'Tour booking created'],
  ['tms.booking.confirmed', 'Tour booking confirmed'],
  ['tms.booking.cancelled', 'Tour booking cancelled'],
  ['tms.booking.reinstated', 'Tour booking reinstated'],
  ['tms.booking.paid', 'Tour booking paid'],
  ['tms.booking.passenger_added', 'Passenger added'],
  ['tms.booking.passenger_removed', 'Passenger removed'],
  ['tms.hold.created', 'Seats held'],
  ['tms.hold.released', 'Held seats released'],
  ['tms.resource.assigned', 'Resource assigned'],
  ['tms.task.completed', 'Operation task completed'],
  ['tms.cost.actual_recorded', 'Actual cost recorded'],
  ['tms.listing.published', 'Tour listed on a sales channel'],
  ['tms.listing.unpublished', 'Tour taken off a sales channel'],
] as const;

export type EventType = (typeof EVENTS)[number][0];

/**
 * What the plugin adds to core, sent on every start. Everything it names
 * starts with `tms.`. A new scope waits for the owner's approval.
 */
export const manifest = {
  title: 'Tours',
  description:
    'Tour products, departures, capacity, bookings, passengers, resources, suppliers and costing',
  version: config.version,
  ui: { remote: 'tms_ui', entry: config.uiEntryUrl },
  api: { url: `${config.publicUrl}/api` },
  scopes: [
    'customers:read',
    'customers:write',
    'payments:read',
    'payments:write',
    'products:read',
    'products:write',
  ],
  subscriptions: [
    'core.payment.*',
    'core.customer.updated',
    'core.customer.merged',
    'core.company.updated',
    'core.company.merged',
    'core.product.updated',
  ],
  jobs: [{ name: LINK_JOB, cron: '17 * * * *' }],
  events: EVENTS.map(([type, label]) => ({
    type,
    label,
    subject: type.startsWith('tms.booking.') ? ('customer' as const) : undefined,
  })),
  activityTypes: [
    { type: 'tms.booking.created', label: 'Booked a tour', icon: 'IconTicket', color: '#2563eb' },
    {
      type: 'tms.booking.confirmed',
      label: 'Tour booking confirmed',
      icon: 'IconTicket',
      color: '#16a34a',
    },
    {
      type: 'tms.booking.cancelled',
      label: 'Tour booking cancelled',
      icon: 'IconTicket',
      color: '#dc2626',
    },
    { type: 'tms.booking.paid', label: 'Paid for a tour', icon: 'IconCash', color: '#16a34a' },
  ],
  permissions: [
    permission(PERMISSIONS.view, 'View tours, itineraries and departures'),
    permission(PERMISSIONS.tourManage, 'Create and change tours and itineraries'),
    permission(PERMISSIONS.tourPublish, 'Publish tours and itineraries'),
    permission(PERMISSIONS.departureManage, 'Schedule departures and change capacity'),
    permission(PERMISSIONS.departureCancel, 'Cancel departures'),
    permission(PERMISSIONS.priceManage, 'Set prices'),
    permission(PERMISSIONS.bookingView, 'View bookings and passengers'),
    permission(PERMISSIONS.bookingManage, 'Create and change bookings and hold seats'),
    permission(PERMISSIONS.bookingConfirm, 'Confirm bookings'),
    permission(PERMISSIONS.bookingCancel, 'Cancel bookings'),
    permission(PERMISSIONS.priceOverride, 'Give booking discounts'),
    permission(
      PERMISSIONS.passengerPersonal,
      'See passport and birth data',
      'Passenger documents, birth dates and emergency contacts',
    ),
    permission(PERMISSIONS.paymentManage, 'Ask for payments and refund them'),
    permission(PERMISSIONS.operationManage, 'Run operations: tasks, readiness, check-in'),
    permission(PERMISSIONS.resourceManage, 'Manage and assign guides, drivers and vehicles'),
    permission(PERMISSIONS.supplierManage, 'Manage suppliers and their services'),
    permission(PERMISSIONS.supplierApprove, 'Approve suppliers'),
    permission(PERMISSIONS.costView, 'See costs and margins'),
    permission(PERMISSIONS.costManage, 'Enter planned and actual costs'),
    permission(PERMISSIONS.costApprove, 'Approve actual costs'),
    permission(PERMISSIONS.settingsManage, 'Change tour settings'),
    permission(
      PERMISSIONS.channelManage,
      'Manage sales channels and API keys',
      'Channels, their commission and the keys their systems call the public API with',
    ),
    permission(PERMISSIONS.channelPublish, 'List tours on sales channels'),
  ],
} satisfies PluginManifest;
