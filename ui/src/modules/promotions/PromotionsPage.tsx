import { channelColumn } from '@/channels/ChannelScope.tsx';
import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconDiscount,
  IconHash,
  IconPercentage,
  IconTag,
  IconTicket,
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
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { day, money } from '~/lib/format.ts';
import { PROMOTION } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useSettingsCrumb } from '@/settings/sections.ts';
import { PROMOTION_KINDS } from './PromotionForm.tsx';
import { type Promotion, usesOf } from './PromotionPanel.tsx';

const STATES = [
  'live',
  'upcoming',
  'expired',
  'used_up',
  'disabled',
] as const satisfies readonly Promotion['state'][];

const takesOff = (row: Promotion) =>
  row.percent === null ? money(row.amount ?? 0, row.currency ?? '') : `${row.percent}%`;

const validity = (row: Promotion) =>
  row.validFrom || row.validUntil
    ? `${row.validFrom ? day(row.validFrom) : '…'} – ${row.validUntil ? day(row.validUntil) : '…'}`
    : '';

const COLUMNS = [
  nameColumn<Promotion>('Code', IconTicket, PROMOTION, (row) => row.code, 160),
  channelColumn<Promotion>(),
  column('label', 'Name', IconTag, (row: Promotion) => row.name, 200),
  column('takesOff', 'Takes off', IconDiscount, takesOff, 120, 'end'),
  column(
    'minimum',
    'Minimum booking',
    IconCoins,
    (row: Promotion) =>
      row.minSubtotal === null ? '' : money(row.minSubtotal, row.currency ?? ''),
    170,
    'end',
  ),
  column('validUntil', 'Valid', IconCalendar, validity, 200),
  column('uses', 'Uses', IconUsers, usesOf, 100, 'end'),
  column(
    'state',
    'Status',
    IconCircleCheck,
    (row: Promotion) => <StatusBadge status={row.state} />,
    120,
  ),
  memberColumn('createdBy', 'Created by', (row: Promotion) => row.createdBy),
];

const FIELDS: ListField<FilterPaths['promotions']>[] = [
  { path: 'subject.code', label: 'Code', type: 'text', icon: IconTicket },
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconTag },
  {
    path: 'subject.state',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: STATES,
  },
  {
    path: 'subject.kind',
    label: 'Takes off',
    type: 'select',
    icon: IconPercentage,
    options: PROMOTION_KINDS,
  },
  { path: 'subject.validFrom', label: 'Valid from', type: 'date', icon: IconCalendar },
  { path: 'subject.validUntil', label: 'Valid until', type: 'date', icon: IconCalendar },
  { path: 'subject.uses', label: 'Uses', type: 'number', icon: IconHash },
  { path: 'subject.createdAt', label: 'Added', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<Promotion, FilterPaths['promotions'], SortKeys['promotions']> = {
  name: 'promotion',
  recordType: PROMOTION,
  icon: IconDiscount,
  title: 'Promo codes',
  allLabel: 'All promo codes',
  newLabel: 'New promo code',
  permission: 'tms.price.manage',
  emptyTitle: 'No promo codes yet',
  emptyText: 'Codes travellers enter for a percent or an amount off show here.',
  fields: FIELDS,
  sortable: ['code', 'validUntil', 'uses', 'createdAt'],
  records: 'promo codes',
  columns: COLUMNS,
  status: (row) => row.state,
  statuses: STATES,
  rowName: (row) => row.code,
  summary: (row) => [takesOff(row), row.name].filter(Boolean).join(' · '),
};

/**
 * The promo codes travellers and staff enter on bookings: what each takes off, when and how often
 * it may, and how often it was. Members who set prices make and change them.
 */
export const PromotionsPage = () => (
  <ListPage
    spec={SPEC}
    parent={useSettingsCrumb()}
    query={useInfiniteQuery(orpc.promotions.list.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
