import {
  IconCalendar,
  IconCalendarRepeat,
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconHash,
  IconLetterCase,
  IconMap2,
  IconMapPin,
  IconPlaneArrival,
  IconReceipt2,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import { type ListField, ListPage, type ListSpec, useListParams } from '~/components/ListPage.tsx';
import { pagesOf } from '~/lib/paging.ts';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Tour } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { PRICING_MODES, TOUR_MARKETS, TOUR_SCHEDULINGS, TOUR_STATUSES } from '~/lib/options.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { TourBulk } from './TourBulk.tsx';

const COLUMNS = [
  nameColumn<Tour>('Name', IconLetterCase, TOUR, (row) => row.name, 240),
  column('code', 'Code', IconHash, (row: Tour) => row.code, 120),
  column('destination', 'Destination', IconMapPin, (row: Tour) => row.destination, 180),
  column('days', 'Days', IconCalendar, (row: Tour) => row.durationDays, 90, 'end'),
  column('scheduling', 'Runs', IconCalendarRepeat, (row: Tour) => label(row.scheduling), 130),
  column('pricingMode', 'Pricing', IconReceipt2, (row: Tour) => label(row.pricingMode), 130),
  column(
    'market',
    'Market',
    IconPlaneArrival,
    (row: Tour) => (row.market ? label(row.market) : ''),
    120,
  ),
  column('currency', 'Currency', IconCoins, (row: Tour) => row.currency, 100),
  column('status', 'Status', IconCircleCheck, (row: Tour) => <StatusBadge status={row.status} />),
  memberColumn('createdBy', 'Created by', (row: Tour) => row.createdBy),
];

const FIELDS: ListField<FilterPaths['tours']>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconLetterCase },
  { path: 'subject.code', label: 'Code', type: 'text', icon: IconHash },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: TOUR_STATUSES,
  },
  {
    path: 'subject.scheduling',
    label: 'Runs',
    type: 'select',
    icon: IconCalendarRepeat,
    options: TOUR_SCHEDULINGS,
  },
  {
    path: 'subject.pricingMode',
    label: 'Pricing',
    type: 'select',
    icon: IconReceipt2,
    options: PRICING_MODES,
  },
  {
    path: 'subject.market',
    label: 'Market',
    type: 'select',
    icon: IconPlaneArrival,
    options: TOUR_MARKETS,
  },
  { path: 'subject.destination', label: 'Destination', type: 'text', icon: IconMapPin },
  { path: 'subject.category', label: 'Category', type: 'text', icon: IconCategory },
  { path: 'subject.durationDays', label: 'Days', type: 'number', icon: IconCalendar },
  { path: 'subject.currency', label: 'Currency', type: 'text', icon: IconCoins },
  { path: 'subject.createdAt', label: 'Added', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<Tour, FilterPaths['tours'], SortKeys['tours']> = {
  name: 'tour',
  recordType: TOUR,
  icon: IconMap2,
  title: 'Tours',
  allLabel: 'All tours',
  newLabel: 'New tour',
  permission: 'tms.tour.manage',
  emptyTitle: 'No tours yet',
  emptyText: 'A tour is a product you sell: its days, prices and departures.',
  fields: FIELDS,
  sortable: ['name', 'code', 'days'],
  records: 'tours',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: TOUR_STATUSES,
  rowName: (row) => row.name,
  summary: (row) => [row.code, row.destination].filter(Boolean).join(' · '),
};

export const ToursPage = () => {
  const [channel] = useChannel();
  const input = pagesOf({ ...useListParams(SPEC.sortable), channelId: channel ?? undefined });

  return (
    <ListPage
      spec={SPEC}
      query={useInfiniteQuery(orpc.tours.list.infiniteOptions(input))}
      bulk={TourBulk}
    />
  );
};
