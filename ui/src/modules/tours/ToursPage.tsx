import {
  IconCalendar,
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconHash,
  IconLetterCase,
  IconMap2,
  IconMapPin,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import { type ListField, ListPage, type ListSpec, useListInput } from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Tour } from '~/lib/api.ts';
import { TOUR_STATUSES } from '~/lib/options.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const COLUMNS = [
  nameColumn<Tour>('Name', IconLetterCase, TOUR, (row) => row.name, 240),
  column('code', 'Code', IconHash, (row: Tour) => row.code, 120),
  column('destination', 'Destination', IconMapPin, (row: Tour) => row.destination, 180),
  column('days', 'Days', IconCalendar, (row: Tour) => row.durationDays, 90),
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

export const ToursPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.tours.list.infiniteOptions(useListInput(SPEC.sortable)))}
  />
);
