import {
  type Icon,
  IconBriefcase,
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarMonth,
  IconChartBar,
  IconCreditCard,
  IconFileCertificate,
  IconDiscount,
  IconFileInvoice,
  IconHandStop,
  IconHourglass,
  IconLayoutDashboard,
  IconMap2,
  IconMessageQuestion,
  IconShare,
  IconTicket,
  IconUsersGroup,
} from '@tabler/icons-react';
import type { Action, Feature } from './access.tsx';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  ENQUIRY,
  LIST_PATHS,
  type RecordType,
  RESOURCE,
  SUPPLIER,
  TOUR_ADDON,
  TOUR,
} from './records.ts';

export interface NavLink {
  /** The page's name, for its link, breadcrumb and the no-access notice. */
  name: string;
  path: string;
  icon: Icon;
  action: Action;
  recordType?: RecordType;
}

const listLink = (recordType: RecordType, name: string, icon: Icon, action: Action): NavLink => ({
  name,
  path: LIST_PATHS[recordType],
  icon,
  action,
  recordType,
});

/** The МТО group's first page, open to every company. */
const MTO_REGISTRATION: NavLink = {
  name: 'Membership registration',
  path: 'mto/registration',
  icon: IconFileCertificate,
  action: 'tms.mto.register',
};

const MTO_JOBS: NavLink = {
  name: 'Job offers',
  path: 'mto/jobs',
  icon: IconBriefcase,
  action: 'tms.mto.register',
};

/** Pages of the МТО group, shown once Tours is connected to MTO. */
export const inMto = (path: string) => path.startsWith('mto/');

/** The pages of features Starter lacks, by their path's first segment. */
const PLAN_FEATURES: Partial<Record<string, Feature>> = {
  operations: 'readiness',
  [LIST_PATHS[RESOURCE]]: 'resources',
  [LIST_PATHS[SUPPLIER]]: 'suppliers',
  [LIST_PATHS[TOUR_ADDON]]: 'addons',
};

/** The plan feature the page at `path` belongs to, if Starter lacks it. */
export const featureAt = (path: string) => PLAN_FEATURES[path.split('/')[0] ?? ''];

export const OVERVIEW: NavLink = {
  name: 'Overview',
  path: 'overview',
  icon: IconLayoutDashboard,
  action: 'tms.tour.view',
};

/**
 * The sidebar under Overview: what is sold, selling it, running it, then money and distribution,
 * and last MTO, the tourism association the company belongs to.
 */
export const NAV_GROUPS: { name: string; links: NavLink[] }[] = [
  {
    name: 'Products',
    links: [
      listLink(TOUR, 'Tours', IconMap2, 'tms.tour.view'),
      listLink(DEPARTURE, 'Departures', IconCalendarEvent, 'tms.tour.view'),
      {
        name: 'Departure calendar',
        path: 'calendar',
        icon: IconCalendarMonth,
        action: 'tms.tour.view',
      },
    ],
  },
  {
    name: 'Sales',
    links: [
      listLink(ENQUIRY, 'Enquiries', IconMessageQuestion, 'tms.enquiry.view'),
      {
        name: 'Quotations',
        path: 'quotations',
        icon: IconFileInvoice,
        action: 'tms.enquiry.view',
      },
      listLink(BOOKING, 'Bookings', IconTicket, 'tms.booking.view'),
      { name: 'Waitlist', path: 'waitlist', icon: IconHourglass, action: 'tms.booking.view' },
      { name: 'Seat holds', path: 'holds', icon: IconHandStop, action: 'tms.booking.view' },
      { name: 'Promo codes', path: 'promotions', icon: IconDiscount, action: 'tms.tour.view' },
    ],
  },
  {
    name: 'Operations',
    links: [
      {
        name: 'Departure operations',
        path: 'operations',
        icon: IconLayoutDashboard,
        action: 'tms.tour.view',
      },
      listLink(RESOURCE, 'Resources', IconUsersGroup, 'tms.tour.view'),
      listLink(SUPPLIER, 'Suppliers', IconBuildingStore, 'tms.tour.view'),
    ],
  },
  {
    name: 'Finance and distribution',
    links: [
      { name: 'Payments', path: 'payments', icon: IconCreditCard, action: 'tms.booking.view' },
      listLink(CHANNEL, 'Channels', IconShare, 'tms.tour.view'),
      { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'tms.cost.view' },
    ],
  },
  {
    name: 'MTO',
    links: [MTO_REGISTRATION, MTO_JOBS],
  },
];

/** Every page in sidebar order; the first one a member may see is their home. */
export const NAV: NavLink[] = [OVERVIEW, ...NAV_GROUPS.flatMap((group) => group.links)];
