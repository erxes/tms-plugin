import {
  IconBuildingStore,
  IconCalendarEvent,
  IconChecklist,
  IconClipboardList,
  IconCoins,
  IconKey,
  IconList,
  IconMap2,
  IconPlane,
  IconRoute,
  IconShare,
  IconTag,
  IconTicket,
  IconTool,
  IconUsers,
  IconUsersGroup,
  IconWallet,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { type ComponentType, lazy } from 'react';
import { RECORD_CONTACTS } from './lib/recordContacts.ts';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  detailPath,
  RESOURCE,
  SUPPLIER,
  timelineOf,
  TOUR,
} from './lib/records.ts';
import { PLUGIN } from './orpc.ts';

/** A slot that loads with its module on first use, so the config stays small. */
const later = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy(async () => ({ default: await load() }));

const booking = () => import('./bookings/BookingPanel.tsx');
const departure = () => import('./departures/DeparturePanel.tsx');
const tour = () => import('./tours/TourPanel.tsx');
const supplier = () => import('./suppliers/SupplierPanel.tsx');
const resource = () => import('./resources/ResourcePanel.tsx');
const channel = () => import('./channels/ChannelPanel.tsx');

/** What web reads from `./config`: the app tab, the page module under `/tms/*` and the panel. */
export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconMap2,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconMap2 }],
  recordTypes: [
    {
      contentType: BOOKING,
      title: 'Booking',
      icon: IconTicket,
      detailPath: detailPath(BOOKING),
      Title: later(async () => (await booking()).BookingTitle),
      Actions: later(async () => (await import('./bookings/BookingActions.tsx')).BookingActions),
      Detail: later(async () => (await booking()).BookingDetail),
      tabs: [
        {
          value: 'passengers',
          label: 'Passengers',
          icon: IconUsers,
          component: later(async () => (await booking()).BookingPassengers),
        },
        {
          value: 'payments',
          label: 'Payments',
          icon: IconWallet,
          component: later(async () => (await booking()).BookingPayments),
        },
      ],
      New: later(async () => (await import('./bookings/NewBooking.tsx')).BookingNew),
      contacts: RECORD_CONTACTS.booking,
      activity: timelineOf(BOOKING),
    },
    {
      contentType: DEPARTURE,
      title: 'Departure',
      icon: IconCalendarEvent,
      detailPath: detailPath(DEPARTURE),
      Title: later(async () => (await departure()).DepartureTitle),
      Actions: later(
        async () => (await import('./departures/DepartureActions.tsx')).DepartureActions,
      ),
      Detail: later(async () => (await departure()).DepartureDetail),
      tabs: [
        {
          value: 'bookings',
          label: 'Bookings',
          icon: IconTicket,
          component: later(async () => (await departure()).DepartureBookingsTab),
        },
        {
          value: 'manifest',
          label: 'Manifest',
          icon: IconClipboardList,
          component: later(async () => (await departure()).DepartureManifestTab),
        },
        {
          value: 'readiness',
          label: 'Readiness',
          icon: IconChecklist,
          component: later(async () => (await departure()).DepartureReadinessTab),
        },
        {
          value: 'team',
          label: 'Team and vehicles',
          icon: IconUsersGroup,
          component: later(async () => (await departure()).DepartureTeamTab),
        },
        {
          value: 'costs',
          label: 'Costs',
          icon: IconCoins,
          component: later(async () => (await departure()).DepartureCostsTab),
        },
      ],
      New: later(async () => (await import('./departures/DepartureForm.tsx')).DepartureNew),
      contacts: RECORD_CONTACTS.departure,
      activity: timelineOf(DEPARTURE),
    },
    {
      contentType: TOUR,
      title: 'Tour',
      icon: IconMap2,
      detailPath: detailPath(TOUR),
      Title: later(async () => (await tour()).TourTitle),
      Actions: later(async () => (await tour()).TourActions),
      Detail: later(async () => (await tour()).TourDetail),
      tabs: [
        {
          value: 'itinerary',
          label: 'Itinerary',
          icon: IconRoute,
          component: later(async () => (await tour()).TourItineraryTab),
        },
        {
          value: 'prices',
          label: 'Prices',
          icon: IconTag,
          component: later(async () => (await tour()).TourPricesTab),
        },
        {
          value: 'departures',
          label: 'Departures',
          icon: IconPlane,
          component: later(async () => (await tour()).TourDeparturesTab),
        },
      ],
      New: later(async () => (await import('./tours/TourForm.tsx')).TourNew),
      activity: timelineOf(TOUR),
    },
    {
      contentType: SUPPLIER,
      title: 'Supplier',
      icon: IconBuildingStore,
      detailPath: detailPath(SUPPLIER),
      Title: later(async () => (await supplier()).SupplierTitle),
      Actions: later(async () => (await supplier()).SupplierActions),
      Detail: later(async () => (await supplier()).SupplierDetail),
      tabs: [
        {
          value: 'services',
          label: 'Services',
          icon: IconList,
          component: later(async () => (await supplier()).SupplierServices),
        },
      ],
      New: later(async () => (await import('./suppliers/SupplierForms.tsx')).SupplierNew),
      contacts: RECORD_CONTACTS.supplier,
      activity: timelineOf(SUPPLIER),
    },
    {
      contentType: RESOURCE,
      title: 'Resource',
      icon: IconTool,
      detailPath: detailPath(RESOURCE),
      Title: later(async () => (await resource()).ResourceTitle),
      Detail: later(async () => (await resource()).ResourceDetail),
      tabs: [
        {
          value: 'assignments',
          label: 'Assignments',
          icon: IconCalendarEvent,
          component: later(async () => (await resource()).ResourceAssignments),
        },
      ],
      New: later(async () => (await import('./resources/ResourceForm.tsx')).ResourceNew),
      activity: timelineOf(RESOURCE),
    },
    {
      contentType: CHANNEL,
      title: 'Channel',
      icon: IconShare,
      detailPath: detailPath(CHANNEL),
      Title: later(async () => (await channel()).ChannelTitle),
      Actions: later(async () => (await channel()).ChannelActions),
      Detail: later(async () => (await channel()).ChannelDetail),
      tabs: [
        {
          value: 'listings',
          label: 'Listings',
          icon: IconList,
          component: later(async () => (await channel()).ChannelListingsTab),
        },
        {
          value: 'keys',
          label: 'API keys',
          icon: IconKey,
          component: later(async () => (await channel()).ChannelKeysTab),
        },
      ],
      New: later(async () => (await import('./channels/ChannelForm.tsx')).ChannelNew),
      activity: timelineOf(CHANNEL),
    },
  ],
  recordSections: [
    {
      contentType: 'core:customer',
      title: 'Travel details',
      icon: IconPlane,
      component: later(async () => (await import('./customers/TravelSection.tsx')).TravelSection),
    },
  ],
  relationTabs: [
    {
      name: 'bookings',
      title: 'Bookings',
      icon: IconTicket,
      component: later(async () => (await import('./customers/RelationTabs.tsx')).BookingsTab),
    },
    {
      name: 'supplier',
      title: 'Supplier',
      icon: IconBuildingStore,
      component: later(async () => (await import('./customers/RelationTabs.tsx')).SupplierTab),
    },
  ],
};
