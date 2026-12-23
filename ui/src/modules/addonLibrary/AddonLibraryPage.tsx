import { channelColumn } from '@/channels/ChannelScope.tsx';
import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconPuzzle,
  IconTag,
  IconUsers,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { label, money } from '~/lib/format.ts';
import { ADDON_UNITS } from '~/lib/options.ts';
import { ADDON_LIBRARY } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useSettingsCrumb } from '@/settings/sections.ts';
import type { LibraryAddon } from './LibraryAddonPanel.tsx';

const priceOf = (row: LibraryAddon) => money(row.price, row.currency);

const COLUMNS = [
  nameColumn<LibraryAddon>('Name', IconTag, ADDON_LIBRARY, (row) => row.name, 220),
  channelColumn<LibraryAddon>(),
  column('unit', 'Charged', IconUsers, (row: LibraryAddon) => label(row.unit), 160),
  column('price', 'Price', IconCoins, priceOf, 140, 'end'),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: LibraryAddon) => <StatusBadge status={activeState(row)} />,
    120,
  ),
  memberColumn('createdBy', 'Created by', (row: LibraryAddon) => row.createdBy),
];

const FIELDS: ListField<FilterPaths['addonLibrary']>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconTag },
  { path: 'subject.unit', label: 'Charged', type: 'select', icon: IconUsers, options: ADDON_UNITS },
  { path: 'subject.currency', label: 'Currency', type: 'text', icon: IconCoins },
  { path: 'subject.price', label: 'Price', type: 'number', icon: IconCoins },
  { path: 'subject.active', label: 'On', type: 'boolean', icon: IconCircleCheck },
  { path: 'subject.createdAt', label: 'Added', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<LibraryAddon, FilterPaths['addonLibrary'], SortKeys['addonLibrary']> = {
  name: 'addon-library',
  recordType: ADDON_LIBRARY,
  icon: IconPuzzle,
  title: 'Add-ons library',
  allLabel: 'All library add-ons',
  newLabel: 'New library add-on',
  permission: 'tms.tour.manage',
  emptyTitle: 'No library add-ons yet',
  emptyText: 'Write an extra once here, then add it to any tour.',
  fields: FIELDS,
  sortable: ['name', 'price', 'createdAt'],
  records: 'library add-ons',
  columns: COLUMNS,
  status: activeState,
  statuses: ['active', 'inactive'],
  rowName: (row) => row.name,
  summary: (row) => [priceOf(row), label(row.unit)].join(' · '),
};

/**
 * The organisation's reusable add-ons: horse rides, transfers, gear rental, each written once
 * and copied into any tour from its Add-ons tab. Kept in Tour settings.
 */
export const AddonLibraryPage = () => (
  <ListPage
    spec={SPEC}
    parent={useSettingsCrumb()}
    query={useInfiniteQuery(orpc.addonLibrary.list.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
