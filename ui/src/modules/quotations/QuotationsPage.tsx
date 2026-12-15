import {
  IconCalendar,
  IconCircleCheck,
  IconCoins,
  IconFileInvoice,
  IconMessageQuestion,
  IconUsers,
} from '@tabler/icons-react';
import type { SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, nameColumn } from '~/components/Columns.tsx';
import { PlainListPage, usePlainListParams } from '~/components/PlainListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day, money } from '~/lib/format.ts';
import { pagesOf } from '~/lib/paging.ts';
import { ENQUIRY } from '~/lib/records.ts';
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

const SORTABLE = [
  'createdAt',
  'validUntil',
  'total',
] as const satisfies readonly SortKeys['quotations'][];

const COLUMNS = [
  nameColumn<Listed>(
    'Quotation',
    IconFileInvoice,
    ENQUIRY,
    quotationName,
    180,
    (row) => row.enquiryId,
  ),
  column(
    'enquiry',
    'Enquiry',
    IconMessageQuestion,
    (row: Listed) => [`E-${row.enquiryNumber}`, row.contactName].filter(Boolean).join(' · '),
    200,
  ),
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

/**
 * Every enquiry's quotations in one place, to follow up what was sent: each opens its enquiry,
 * where its programme, costs and versions are.
 */
export const QuotationsPage = () => {
  const params = usePlainListParams(STATUSES, SORTABLE);

  const query = useInfiniteQuery(
    orpc.quotations.listAll.infiniteOptions(pagesOf({ ...params.input, limit: 50 })),
  );

  return (
    <PlainListPage
      name="quotations"
      icon={IconFileInvoice}
      title="Quotations"
      allLabel="Current quotations"
      statuses={STATUSES}
      params={params}
      columns={COLUMNS}
      query={query}
      emptyText="Quotations made for enquiries show here."
    />
  );
};
