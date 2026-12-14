import type { PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { ASSISTANT_SKILLS } from '#/assistant.ts';
import { config, PLUGIN } from '#/config.ts';
import { NOTIFICATION_KINDS } from '#/modules/notifications/notices.ts';
import { OBJECTS } from '#/objects.ts';
import { RELATIONS } from '#/relations.ts';
import { TIMELINE_MANIFEST } from '#/timelines.ts';
import { TRANSLATIONS } from '#/translations.ts';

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

/** Core answered that it has no such record. */
export const isGone = (error: unknown) => error instanceof ORPCError && error.code === 'NOT_FOUND';

/** What a core read returned, or null when core no longer has the record; other failures throw. */
export const unlessGone = async <T>(read: Promise<T>): Promise<T | null> =>
  read.catch((error: unknown) => {
    if (isGone(error)) return null;

    throw error;
  });

export const LINK_JOB = 'core.link';

/** Cancels a cancelled booking's open invoices in core, so nobody pays them. */
export const CLOSE_INVOICES_JOB = 'booking.close-invoices';

export const NOTIFY_JOB = 'notify';

export const REMIND_JOB = 'remind';

/** Cancels bookings left unpaid past the organisation's grace days (`cancelUnpaidAfterDays`). */
export const CANCEL_OVERDUE_JOB = 'booking.cancel-overdue';

/**
 * Offers freed seats to a departure's waitlist and lets lapsed offers go. Queued when seats free
 * up on a departure with a waitlist; the schedule also catches offers whose hold lapsed.
 */
export const WAITLIST_JOB = 'waitlist.offer';

/** Sends MTO the tourists served per month and country, when they changed (`modules/mto`). */
export const MTO_PUSH_JOB = 'mto.push';

/** The MTO tile in Settings › Integrations, for members of the tourism association. */
export const MTO_INTEGRATION = 'mto';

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
  paymentRecord: 'tms.payment.record',
  operationManage: 'tms.operation.manage',
  resourceManage: 'tms.resource.manage',
  supplierManage: 'tms.supplier.manage',
  supplierApprove: 'tms.supplier.approve',
  supplierContract: 'tms.supplier.contract',
  costView: 'tms.cost.view',
  costManage: 'tms.cost.manage',
  costApprove: 'tms.cost.approve',
  settingsManage: 'tms.settings.manage',
  channelManage: 'tms.channel.manage',
  channelPublish: 'tms.channel.publish',
  enquiryView: 'tms.enquiry.view',
  enquiryManage: 'tms.enquiry.manage',
  quotationManage: 'tms.quotation.manage',
  quotationIssue: 'tms.quotation.issue',
  mtoRegister: 'tms.mto.register',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const STAFF: Permission[] = [
  PERMISSIONS.view,
  PERMISSIONS.bookingView,
  PERMISSIONS.bookingManage,
  PERMISSIONS.bookingConfirm,
  PERMISSIONS.bookingCancel,
  PERMISSIONS.passengerPersonal,
  PERMISSIONS.paymentManage,
  PERMISSIONS.paymentRecord,
  PERMISSIONS.operationManage,
  PERMISSIONS.enquiryView,
  PERMISSIONS.enquiryManage,
];

const GROUP = 'Tours';

/** MTO's permissions are their own group: they open MTO's pages, not anything in Tours. */
const MTO_GROUP = 'MTO';

const permission = (action: Permission, label: string, description?: string) => ({
  action,
  label,
  description,
  group: GROUP,
});

/**
 * What the plugin adds to core, sent on every start. Everything it names
 * starts with `tms.`. A new scope waits for the owner's approval.
 */
export const manifest = {
  title: 'Tours',
  // Its words in Mongolian, which core shows in the member's language.
  translations: TRANSLATIONS,
  description:
    'Tour products, departures, capacity, bookings, passengers, resources, suppliers and costing',
  version: config.version,
  ui: { remote: 'tms_ui', entry: config.uiEntryUrl },
  // `server.ts` serves the member procedures as REST at /api/member/v1, the portal API at
  // /portal/v1 (its /me routes for the signed-in traveller), and their documents here.
  api: {
    url: `${config.publicUrl}/api`,
    docs: [
      { audience: 'member', path: '/openapi/member.json' },
      { audience: 'portal', path: '/openapi/portal.json' },
    ],
  },
  scopes: [
    'customers:read',
    'customers:write',
    // A tour priced in a currency no gateway takes is invoiced in the organisation's own at
    // the rate in force (`modules/bookings/invoiceFx.ts`).
    'exchange_rates:read',
    // Tour pictures: the builder shows members their own, and `public/images.ts` serves a
    // published, listed tour's to its channels' websites.
    'files:read',
    'notifications:write',
    'payments:read',
    'payments:write',
    'products:read',
    'products:write',
    'users:read',
    'portals:write',
    // The MTO connection code (`modules/mto`).
    'secrets:write',
  ],
  subscriptions: [
    'core.payment.*',
    'core.customer.updated',
    'core.customer.merged',
    'core.customer.deleted',
    'core.company.updated',
    'core.company.merged',
    'core.company.deleted',
    'core.product.updated',
  ],
  jobs: [
    { name: LINK_JOB, cron: '17 * * * *', onInstall: true },
    { name: CLOSE_INVOICES_JOB, retry: { attempts: 25, delay: 30, maxDelay: 3600 } },
    { name: NOTIFY_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
    { name: REMIND_JOB, cron: '23 * * * *', onInstall: true },
    { name: CANCEL_OVERDUE_JOB, cron: '41 * * * *', onInstall: true },
    {
      name: WAITLIST_JOB,
      cron: '*/10 * * * *',
      retry: { attempts: 10, delay: 30, maxDelay: 3600 },
    },
    { name: MTO_PUSH_JOB, cron: '29 * * * *' },
  ],
  integrations: [
    {
      key: MTO_INTEGRATION,
      name: 'mto.tms',
      summary: 'Send MTO how many tourists you served each month, by country',
      category: 'productivity',
      permission: PERMISSIONS.settingsManage,
    },
  ],
  // Bookings and trips in core's customer filter (`relations.ts`).
  relations: RELATIONS,
  objects: OBJECTS,
  ...TIMELINE_MANIFEST,
  notificationKinds: NOTIFICATION_KINDS,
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
    permission(
      PERMISSIONS.paymentRecord,
      'Record bank transfers',
      'Mark a booking paid once its transfer reaches the account',
    ),
    permission(PERMISSIONS.operationManage, 'Run operations: tasks, readiness, check-in'),
    permission(PERMISSIONS.resourceManage, 'Manage and assign guides, drivers and vehicles'),
    permission(PERMISSIONS.supplierManage, 'Manage suppliers and their services'),
    permission(PERMISSIONS.supplierApprove, 'Approve suppliers'),
    permission(
      PERMISSIONS.supplierContract,
      'See and set supplier contracts and rates',
      'Contract references, payment terms and service rates',
    ),
    permission(PERMISSIONS.costView, 'See costs and margins'),
    permission(PERMISSIONS.costManage, 'Enter planned and actual costs'),
    permission(PERMISSIONS.costApprove, 'Approve actual costs'),
    permission(PERMISSIONS.settingsManage, 'Change tour settings'),
    permission(
      PERMISSIONS.channelManage,
      'Manage sales channels',
      'Channels, their commission, the portal each runs on, what it may do, and their website drafts',
    ),
    permission(
      PERMISSIONS.channelPublish,
      'List tours on sales channels',
      'What each channel sells, and publishing its website for visitors',
    ),
    permission(PERMISSIONS.enquiryView, 'View enquiries and quotations'),
    permission(PERMISSIONS.enquiryManage, 'Take and change enquiries'),
    permission(
      PERMISSIONS.quotationManage,
      'Prepare quotations',
      'Tailor-made itineraries, supplier and other costs, markup',
    ),
    permission(
      PERMISSIONS.quotationIssue,
      'Issue quotations and record the answer',
      'Send prices to customers, accept or decline them, and book an accepted one',
    ),
    {
      action: PERMISSIONS.mtoRegister,
      label: 'Fill the MTO membership registration',
      description:
        "The company's MTO registration form, and the job offers it posts on MTO's website",
      group: MTO_GROUP,
    },
  ],
  permissionSets: [
    {
      key: 'staff',
      label: 'Tours staff',
      description: 'Sells and runs tours: enquiries, bookings, payments, tasks and check-in',
      permissions: STAFF,
      defaultRoles: ['member'],
    },
    {
      key: 'manager',
      label: 'Tours manager',
      description: 'Everything in Tours, with prices, costs, suppliers, channels and settings',
      permissions: Object.values(PERMISSIONS).filter(
        (action) => action !== PERMISSIONS.mtoRegister,
      ),
    },
    {
      key: 'mto',
      label: 'MTO registration',
      description: "Fills the company's MTO membership registration",
      permissions: [PERMISSIONS.mtoRegister],
    },
  ],
  assistant: { skills: ASSISTANT_SKILLS },
} satisfies PluginManifest;
