import {
  IconAdjustmentsHorizontal,
  IconBrowser,
  IconBell,
  IconCategory,
  IconCash,
  IconCircleX,
  IconClockPause,
  IconCreditCard,
  IconDiscount,
  IconHash,
  IconHourglass,
  IconListCheck,
  IconMapPin,
  IconPuzzle,
  IconRoute,
  IconReceipt,
  IconReceiptRefund,
  IconUserCheck,
  IconWorld,
  type Icon,
} from '@tabler/icons-react';
import { useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import type { Action } from '~/lib/access.tsx';
import {
  ADDON_LIBRARY,
  DESTINATION,
  PROMOTION,
  type RecordType,
  TOUR_CATEGORY,
} from '~/lib/records.ts';

/** The sidebar's groups of settings pages, in order. The English name is the translation key. */
const SETTINGS_GROUPS = [
  'General',
  'Tours',
  'Bookings',
  'Money',
  'Operations',
  'Access and connections',
] as const;

export const SETTINGS_HOME = '/tms/settings';

/** The breadcrumb a settings page that lists records starts with. */
export const useSettingsCrumb = () => {
  const { t } = useTranslation('tms');

  const link = useChannelLink();

  return { label: t('Settings'), to: link(SETTINGS_HOME) };
};

interface SettingsSection {
  id: string;
  group: (typeof SETTINGS_GROUPS)[number];
  /** The English name, which is the translation key. */
  name: string;
  icon: Icon;
  /**
   * `form`: a page of the one settings form, saved by its Save bar. `instant`: a page whose
   * changes save at once, so it shows no Save bar.
   */
  saves: 'form' | 'instant';
  /** What the member needs to open the page. */
  action: Action;
  /** An editor with a preview needs more room than a column of fields. */
  wide?: boolean;
  /** A list of records with core's side panel, as the other list pages show one. */
  recordType?: RecordType;
}

const FORM = { saves: 'form', action: 'tms.settings.manage' } as const;

const LIST = { group: 'Tours', saves: 'instant', action: 'tms.tour.manage' } as const;

/** The settings pages in the sidebar's order, group by group: `/tms/settings/<id>`. */
const SETTINGS_SECTIONS = [
  { id: 'general', group: 'General', name: 'General', icon: IconAdjustmentsHorizontal, ...FORM },
  { id: 'itineraries', name: 'Itinerary builder', icon: IconRoute, wide: true, ...LIST },
  { id: 'addons', recordType: ADDON_LIBRARY, name: 'Add-ons library', icon: IconPuzzle, ...LIST },
  { id: 'destinations', recordType: DESTINATION, name: 'Destinations', icon: IconMapPin, ...LIST },
  {
    id: 'categories',
    recordType: TOUR_CATEGORY,
    name: 'Tour categories',
    icon: IconCategory,
    ...LIST,
  },
  { id: 'bookings', group: 'Bookings', name: 'Booking numbers', icon: IconHash, ...FORM },
  { id: 'holds', group: 'Bookings', name: 'Seat holds', icon: IconClockPause, ...FORM },
  { id: 'details', group: 'Bookings', name: 'Passenger details', icon: IconUserCheck, ...FORM },
  { id: 'reasons', group: 'Bookings', name: 'Cancel reasons', icon: IconCircleX, ...FORM },
  { id: 'waitlist', group: 'Bookings', name: 'Waitlist', icon: IconHourglass, ...FORM },
  { id: 'sales', group: 'Money', name: 'Sales and deposits', icon: IconCash, ...FORM },
  {
    id: 'promotions',
    group: 'Money',
    name: 'Promo codes',
    icon: IconDiscount,
    saves: 'instant',
    action: 'tms.tour.view',
    recordType: PROMOTION,
  },
  { id: 'refunds', group: 'Money', name: 'Refunds', icon: IconReceiptRefund, ...FORM },
  {
    id: 'payments',
    group: 'Money',
    name: 'Payments',
    icon: IconCreditCard,
    saves: 'instant',
    action: 'tms.settings.manage',
  },
  {
    id: 'receipts',
    group: 'Money',
    name: 'Receipts',
    icon: IconReceipt,
    saves: 'instant',
    action: 'tms.settings.manage',
    wide: true,
  },
  {
    id: 'checklist',
    group: 'Operations',
    name: 'Readiness checklist',
    icon: IconListCheck,
    ...FORM,
  },
  { id: 'notifications', group: 'Operations', name: 'Notifications', icon: IconBell, ...FORM },
  {
    id: 'site',
    group: 'Access and connections',
    name: 'Website',
    icon: IconBrowser,
    saves: 'instant',
    action: 'tms.channel.manage',
    wide: true,
  },
  {
    id: 'website',
    group: 'Access and connections',
    name: 'Website API',
    icon: IconWorld,
    saves: 'instant',
    action: 'tms.channel.manage',
  },
] as const satisfies SettingsSection[];

export const SETTINGS_RECORDS = SETTINGS_SECTIONS.filter((section) => 'recordType' in section);

export type SectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const sectionOf = (id: string | undefined): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((section) => section.id === id);

/** Each group with the pages the member may open, in the sidebar's order; empty groups left out. */
export const settingsByGroup = (can: (action: Action) => boolean) =>
  SETTINGS_GROUPS.map((group) => ({
    group,
    sections: SETTINGS_SECTIONS.filter((section) => section.group === group && can(section.action)),
  })).filter(({ sections }) => sections.length > 0);

/** What lets the member into settings: the need of a page they may open, else the form's. */
export const settingsAction = (can: (action: Action) => boolean): Action =>
  SETTINGS_SECTIONS.find((section) => can(section.action))?.action ?? FORM.action;
