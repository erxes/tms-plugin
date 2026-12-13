import {
  type Icon,
  IconBriefcase,
  IconBuildingStore,
  IconBus,
  IconCalendarEvent,
  IconCalendarMonth,
  IconChartBar,
  IconChefHat,
  IconLanguage,
  IconLayoutDashboard,
  IconMap2,
  IconMessageQuestion,
  IconNews,
  IconSchool,
  IconShare,
  IconTicket,
  IconUsersGroup,
  IconWorld,
} from '@tabler/icons-react';
import type { Action } from './access.tsx';
import type { MtoPage } from './api.ts';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  ENQUIRY,
  LIST_PATHS,
  type RecordType,
  RESOURCE,
  SUPPLIER,
  TOUR,
} from './records.ts';

export interface NavLink {
  /** The page's name, for its link, breadcrumb and the no-access notice. */
  name: string;
  path: string;
  icon: Icon;
  action: Action;
  recordType?: RecordType;
  /** MTO's page for members, locked until the company's MTO membership is active. */
  mtoPage?: MtoPage;
}

const listLink = (recordType: RecordType, name: string, icon: Icon, action: Action): NavLink => ({
  name,
  path: LIST_PATHS[recordType],
  icon,
  action,
  recordType,
});

const mtoLink = (mtoPage: MtoPage, name: string, icon: Icon): NavLink => ({
  name,
  path: `mto/${mtoPage}`,
  icon,
  action: 'tms.mto.register',
  mtoPage,
});

/** MTO's pages for its members, each opened at `/tms/mto/<page>`. */
export const MTO_MEMBER_LINKS: NavLink[] = [
  mtoLink('guides', 'Tour guides and interpreters', IconLanguage),
  mtoLink('teachers', 'Teachers and researchers', IconSchool),
  mtoLink('drivers', 'Tourist transport drivers', IconBus),
  mtoLink('chefs', 'Chefs', IconChefHat),
  mtoLink('jobs', 'Job offers', IconBriefcase),
  mtoLink('news', 'News', IconNews),
];

export const OVERVIEW: NavLink = {
  name: 'Overview',
  path: 'overview',
  icon: IconLayoutDashboard,
  action: 'tms.tour.view',
};

/**
 * The sidebar under Overview: selling first, then what is sold, running it, the numbers, and last
 * MTO, the tourism association the company belongs to.
 */
export const NAV_GROUPS: { name: string; links: NavLink[] }[] = [
  {
    name: 'Sales',
    links: [
      listLink(ENQUIRY, 'Enquiries', IconMessageQuestion, 'tms.enquiry.view'),
      listLink(BOOKING, 'Bookings', IconTicket, 'tms.booking.view'),
      listLink(CHANNEL, 'Channels', IconShare, 'tms.tour.view'),
    ],
  },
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
    name: 'Reports',
    links: [{ name: 'Reports', path: 'reports', icon: IconChartBar, action: 'tms.cost.view' }],
  },
  {
    name: 'MTO',
    links: [
      {
        name: 'Membership registration',
        path: 'mto',
        icon: IconWorld,
        action: 'tms.mto.register',
      },
      ...MTO_MEMBER_LINKS,
    ],
  },
];

/** Every page in sidebar order; the first one a member may see is their home. */
export const NAV: NavLink[] = [OVERVIEW, ...NAV_GROUPS.flatMap((group) => group.links)];
