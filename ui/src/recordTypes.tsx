import {
  IconBed,
  IconBuildingStore,
  IconCalendarEvent,
  IconChecklist,
  IconClipboardList,
  IconCoins,
  IconHourglass,
  IconLanguage,
  IconList,
  IconMap2,
  IconPlane,
  IconPuzzle,
  IconRoute,
  IconShare,
  IconTag,
  IconTicket,
  IconTool,
  IconUsers,
  IconUsersGroup,
  IconWallet,
} from '@tabler/icons-react';
import type { IUIConfig, TRecordDataFields } from 'erxes-ui';
import { RECORD_CONTACTS } from '~/lib/recordContacts.ts';
import {
  BOOKING,
  CHANNEL,
  DEPARTURE,
  detailPath,
  RESOURCE,
  SUPPLIER,
  timelineOf,
  TOUR,
} from '~/lib/records.ts';
import { later } from './later.ts';
import { client, orpc, PLUGIN } from './orpc.ts';

type PropertyType = Parameters<typeof client.properties.save>[0]['type'];

const dataFieldsOf = (type: PropertyType): TRecordDataFields => ({
  type: `${PLUGIN}.${type}`,
  values: (id) => orpc.properties.get.queryOptions({ input: { type, id } }),
  save: (id, patch) => client.properties.save({ type, id, patch }),
});

const booking = () => import('@/bookings/BookingPanel.tsx');
const departure = () => import('@/departures/DeparturePanel.tsx');
const tour = () => import('@/tours/TourPanel.tsx');
const supplier = () => import('@/suppliers/SupplierPanel.tsx');
const resource = () => import('@/resources/ResourcePanel.tsx');
const channel = () => import('@/channels/ChannelPanel.tsx');

/** Each record TMS adds to core's side panel: its title, actions, detail and tabs. */
export const RECORD_TYPES: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: BOOKING,
    title: 'Booking',
    icon: IconTicket,
    detailPath: detailPath(BOOKING),
    Title: later(async () => (await booking()).BookingTitle),
    Actions: later(async () => (await import('@/bookings/BookingActions.tsx')).BookingActions),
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
    New: later(async () => (await import('@/bookings/NewBooking.tsx')).BookingNew),
    contacts: RECORD_CONTACTS.booking,
    activity: timelineOf(BOOKING),
    dataFields: dataFieldsOf('booking'),
  },
  {
    contentType: DEPARTURE,
    title: 'Departure',
    icon: IconCalendarEvent,
    detailPath: detailPath(DEPARTURE),
    Title: later(async () => (await departure()).DepartureTitle),
    Actions: later(
      async () => (await import('@/departures/DepartureActions.tsx')).DepartureActions,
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
        value: 'waitlist',
        label: 'Waitlist',
        icon: IconHourglass,
        component: later(async () => (await departure()).DepartureWaitlistTab),
      },
      {
        value: 'manifest',
        label: 'Manifest',
        icon: IconClipboardList,
        component: later(async () => (await departure()).DepartureManifestTab),
      },
      {
        value: 'rooming',
        label: 'Rooming',
        icon: IconBed,
        component: later(async () => (await departure()).DepartureRoomingTab),
      },
      {
        value: 'readiness',
        label: 'Readiness',
        icon: IconChecklist,
        component: later(async () => (await departure()).DepartureReadinessTab),
      },
      {
        value: 'team',
        label: 'Team',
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
    New: later(async () => (await import('@/departures/DepartureForm.tsx')).DepartureNew),
    contacts: RECORD_CONTACTS.departure,
    activity: timelineOf(DEPARTURE),
    dataFields: dataFieldsOf('departure'),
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
        value: 'addons',
        label: 'Add-ons',
        icon: IconPuzzle,
        component: later(async () => (await tour()).TourAddonsTab),
      },
      {
        value: 'departures',
        label: 'Departures',
        icon: IconPlane,
        component: later(async () => (await tour()).TourDeparturesTab),
      },
      {
        value: 'translations',
        label: 'Translations',
        icon: IconLanguage,
        component: later(async () => (await tour()).TourTranslationsTab),
      },
    ],
    New: later(async () => (await import('@/tours/TourForm.tsx')).TourNew),
    activity: timelineOf(TOUR),
    dataFields: dataFieldsOf('tour'),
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
    New: later(async () => (await import('@/suppliers/SupplierForms.tsx')).SupplierNew),
    contacts: RECORD_CONTACTS.supplier,
    activity: timelineOf(SUPPLIER),
    dataFields: dataFieldsOf('supplier'),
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
    New: later(async () => (await import('@/resources/ResourceForm.tsx')).ResourceNew),
    activity: timelineOf(RESOURCE),
    dataFields: dataFieldsOf('resource'),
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
    ],
    New: later(async () => (await import('@/channels/ChannelForm.tsx')).ChannelNew),
    activity: timelineOf(CHANNEL),
    dataFields: dataFieldsOf('channel'),
  },
];
