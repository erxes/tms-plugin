import {
  IconBuildingStore,
  IconCalendarEvent,
  IconMap2,
  IconPlane,
  IconSettings,
  IconTicket,
  IconWorld,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { addConfigWords } from '~/i18n/configWords.ts';
import { later } from '~/lib/configSlots.ts';
import { RECORD_TYPES } from '~/lib/recordTypes.ts';
import { PLUGIN } from './orpc.ts';

addConfigWords();

export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconMap2,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconMap2 }],
  settings: [{ path: `/${PLUGIN}/settings`, label: 'Settings', icon: IconSettings }],
  // Settings › Integrations › MTO: core draws the page, TMS the connection tab.
  integrations: [
    {
      key: 'mto',
      icon: IconWorld,
      tabs: [
        {
          value: 'connection',
          label: 'Connection',
          component: later(async () => (await import('@/mto/MtoConnection.tsx')).MtoConnection),
        },
      ],
    },
  ],
  dashboardWidgets: [
    {
      name: 'next-departures',
      title: 'Next departures',
      description: 'Departures in the next two weeks, with their seats and readiness.',
      icon: IconCalendarEvent,
      preview: 'table',
      component: later(async () => (await import('@/overview/NextDepartures.tsx')).NextDepartures),
    },
  ],
  recordTypes: RECORD_TYPES,
  recordSections: [
    {
      contentType: 'core:customer',
      title: 'Travel details',
      icon: IconPlane,
      component: later(async () => (await import('@/customers/TravelSection.tsx')).TravelSection),
    },
  ],
  relationTabs: [
    {
      name: 'bookings',
      title: 'Bookings',
      icon: IconTicket,
      hosts: ['core:customer'],
      component: later(async () => (await import('@/customers/RelationTabs.tsx')).BookingsTab),
    },
    {
      name: 'supplier',
      title: 'Supplier',
      icon: IconBuildingStore,
      hosts: ['core:company'],
      component: later(async () => (await import('@/customers/RelationTabs.tsx')).SupplierTab),
    },
  ],
};
