import {
  IconCategory,
  IconCircleCheck,
  IconLetterCase,
  IconPercentage,
  IconShare,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import { type ListField, ListPage, type ListSpec, useListInput } from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Channel } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { BOOKING_CHANNELS } from '~/lib/options.ts';
import { CHANNEL } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const stateOf = (row: Channel) => (row.active ? 'active' : 'inactive');

const COLUMNS = [
  nameColumn<Channel>('Name', IconLetterCase, CHANNEL, (row) => row.name, 220),
  column('kind', 'Kind', IconCategory, (row: Channel) => label(row.kind), 120),
  column(
    'commission',
    'Commission',
    IconPercentage,
    (row: Channel) => `${row.commissionPercent}%`,
    120,
    'end',
  ),
  column('status', 'Status', IconCircleCheck, (row: Channel) => (
    <StatusBadge status={stateOf(row)} />
  )),
  memberColumn('createdBy', 'Created by', (row: Channel) => row.createdBy),
];

const FIELDS: ListField<FilterPaths['channels']>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconLetterCase },
  {
    path: 'subject.kind',
    label: 'Kind',
    type: 'select',
    icon: IconCategory,
    options: BOOKING_CHANNELS,
  },
  { path: 'subject.active', label: 'On', type: 'boolean', icon: IconCircleCheck },
  { path: 'subject.commissionPercent', label: 'Commission', type: 'number', icon: IconPercentage },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<Channel, FilterPaths['channels'], SortKeys['channels']> = {
  name: 'channel',
  recordType: CHANNEL,
  icon: IconShare,
  title: 'Channels',
  allLabel: 'All channels',
  newLabel: 'New channel',
  permission: 'tms.channel.manage',
  emptyTitle: 'No channels yet',
  emptyText:
    'Agents, websites and other systems that sell your tours. Each sells only what you list for it.',
  fields: FIELDS,
  sortable: ['name', 'kind', 'commission'],
  records: 'channels',
  columns: COLUMNS,
  status: stateOf,
  statuses: ['active', 'inactive'],
  rowName: (row) => row.name,
  summary: (row) => `${label(row.kind)} · ${row.commissionPercent}%`,
};

export const ChannelsPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.channels.list.infiniteOptions(useListInput(SPEC.sortable)))}
  />
);
