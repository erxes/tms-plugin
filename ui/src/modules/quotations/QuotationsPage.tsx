import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconFileInvoice,
  IconHash,
  IconLetterCase,
  IconMessageQuestion,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, nameColumn } from '~/components/Columns.tsx';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day, money } from '~/lib/format.ts';
import { QUOTATION } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { quotationName } from './QuotationPreview.tsx';

type Listed = Outputs['quotations']['listAll']['items'][number];

const STATUSES = [
  'draft',
  'issued',
  'accepted',
  'declined',
  'expired',
  'superseded',
  'not_selected',
] as const satisfies readonly Listed['status'][];

const enquiryOf = (row: Listed) =>
  [`E-${row.enquiryNumber}`, row.contactName].filter(Boolean).join(' · ');

const COLUMNS = [
  nameColumn<Listed>('Quotation', IconFileInvoice, QUOTATION, quotationName, 200),
  column('enquiry', 'Enquiry', IconMessageQuestion, enquiryOf, 220),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: Listed) => <StatusBadge status={row.status} />,
    120,
  ),
  column(
    'total',
    'Price',
    IconCoins,
    (row: Listed) => money(row.sellingTotal, row.currency),
    130,
    'end',
  ),
  column(
    'travellers',
    'Travellers',
    IconUsers,
    (row: Listed) => `${row.adults} + ${row.children} + ${row.infants}`,
    100,
  ),
  column(
    'validUntil',
    'Valid until',
    IconCalendar,
    (row: Listed) => (row.validUntil ? day(row.validUntil) : ''),
    120,
  ),
  column('createdAt', 'Created', IconCalendar, (row: Listed) => dateTime(row.createdAt), 150),
];

const FIELDS: ListField<FilterPaths['quotations']>[] = [
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: STATUSES,
  },
  { path: 'subject.label', label: 'Label', type: 'text', icon: IconLetterCase },
  { path: 'subject.contactName', label: 'Customer', type: 'text', icon: IconUser },
  { path: 'subject.enquiryNumber', label: 'Enquiry', type: 'number', icon: IconHash },
  { path: 'subject.sellingTotal', label: 'Price', type: 'number', icon: IconCoins },
  { path: 'subject.validUntil', label: 'Valid until', type: 'date', icon: IconCalendar },
  { path: 'subject.createdAt', label: 'Created', type: 'date', icon: IconCalendar },
];

const SPEC: ListSpec<Listed, FilterPaths['quotations'], SortKeys['quotations']> = {
  name: 'quotation',
  recordType: QUOTATION,
  icon: IconFileInvoice,
  title: 'Quotations',
  allLabel: 'All quotations',
  newLabel: 'New quotation',
  permission: 'tms.quotation.manage',
  emptyTitle: 'No quotations yet',
  emptyText: 'Quotations made for enquiries show here.',
  fields: FIELDS,
  sortable: ['createdAt', 'validUntil', 'total'],
  records: 'quotations',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: STATUSES,
  rowName: quotationName,
  summary: (row) => `${enquiryOf(row)} · ${money(row.sellingTotal, row.currency)}`,
};

/**
 * Every enquiry's quotations in one place, to follow up what was sent: each opens in the side
 * panel with its enquiry, programme, costs and versions.
 */
export const QuotationsPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.quotations.listAll.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
