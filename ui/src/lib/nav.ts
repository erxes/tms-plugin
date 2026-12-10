import {
  type Icon,
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarMonth,
  IconChartBar,
  IconLayoutDashboard,
  IconMap2,
  IconMessageQuestion,
  IconShare,
  IconTicket,
  IconUsersGroup,
  IconWorld,
} from '@tabler/icons-react';
import type { Action } from './access.tsx';

export interface NavLink {
  /** The page's name, for its link, breadcrumb and the no-access notice. */
  name: string;
  path: string;
  icon: Icon;
  action: Action;
}

export const OVERVIEW: NavLink = {
  name: 'Overview',
  path: 'overview',
  icon: IconLayoutDashboard,
  action: 'tms.tour.view',
};

/**
 * The sidebar under Overview: selling first, then what is sold, running it, the numbers, and last
 * the tourism association the company belongs to.
 */
export const NAV_GROUPS: { name: string; links: NavLink[] }[] = [
  {
    name: 'Sales',
    links: [
      {
        name: 'Enquiries',
        path: 'enquiries',
        icon: IconMessageQuestion,
        action: 'tms.enquiry.view',
      },
      { name: 'Bookings', path: 'bookings', icon: IconTicket, action: 'tms.booking.view' },
      { name: 'Channels', path: 'channels', icon: IconShare, action: 'tms.tour.view' },
    ],
  },
  {
    name: 'Products',
    links: [
      { name: 'Tours', path: 'tours', icon: IconMap2, action: 'tms.tour.view' },
      { name: 'Departures', path: 'departures', icon: IconCalendarEvent, action: 'tms.tour.view' },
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
      { name: 'Resources', path: 'resources', icon: IconUsersGroup, action: 'tms.tour.view' },
      { name: 'Suppliers', path: 'suppliers', icon: IconBuildingStore, action: 'tms.tour.view' },
    ],
  },
  {
    name: 'Reports',
    links: [{ name: 'Reports', path: 'reports', icon: IconChartBar, action: 'tms.cost.view' }],
  },
  {
    name: 'Association',
    links: [{ name: 'MTO', path: 'mto', icon: IconWorld, action: 'tms.mto.register' }],
  },
];

/** Every page in sidebar order; the first one a member may see is their home. */
export const NAV: NavLink[] = [OVERVIEW, ...NAV_GROUPS.flatMap((group) => group.links)];
