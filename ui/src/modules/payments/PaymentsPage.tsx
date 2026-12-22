import {
  IconArrowBackUp,
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconCoins,
  IconCreditCard,
  IconReceiptRefund,
  IconTicket,
  IconUser,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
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
import { PAYMENT } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Listed = Outputs['payments']['listAll']['items'][number];

const STATUSES = [
  'pending',
  'paid',
  'refunded',
  'cancelled',
  'expired',
  'failed',
] as const satisfies readonly Listed['status'][];

/** How the payment's latest refund went, in staff's words. */
const REFUNDS = {
  pending: { text: 'Refund sent', variant: 'info' },
  uncertain: { text: 'Refund unconfirmed', variant: 'warning' },
  succeeded: { text: 'Refund done', variant: 'success' },
  rejected: { text: 'Refund refused', variant: 'destructive' },
} as const satisfies Record<NonNullable<Listed['refundStatus']>, object>;

export const LatestRefund = ({ status }: { status: Listed['refundStatus'] }) => {
  const { t } = useTranslation('tms');

  if (!status) return null;

  return <Badge variant={REFUNDS[status].variant}>{t(REFUNDS[status].text)}</Badge>;
};

const amountColumn = (
  id: 'amount' | 'paidAmount' | 'refundedAmount',
  label: string,
  icon: typeof IconCoins,
) =>
  column(
    id,
    label,
    icon,
    (row: Listed) => (row[id] ? money(row[id], row.currency) : ''),
    130,
    'end',
  );

const COLUMNS = [
  nameColumn<Listed>('Booking', IconTicket, PAYMENT, (row) => row.bookingNumber, 150),
  column('traveller', 'Traveller', IconUser, (row: Listed) => row.customerName, 180),
  column(
    'departure',
    'Departure',
    IconCalendarEvent,
    (row: Listed) => `${row.departureCode} · ${day(row.startDate)}`,
    240,
  ),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: Listed) => <StatusBadge status={row.status} />,
    120,
  ),
  amountColumn('amount', 'Amount', IconCoins),
  amountColumn('paidAmount', 'Paid', IconCreditCard),
  amountColumn('refundedAmount', 'Refunded', IconArrowBackUp),
  column(
    'refund',
    'Refund status',
    IconReceiptRefund,
    (row: Listed) => <LatestRefund status={row.refundStatus} />,
    150,
  ),
  column('createdAt', 'Created', IconCalendar, (row: Listed) => dateTime(row.createdAt), 150),
];

const FIELDS: ListField<FilterPaths['payments']>[] = [
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: STATUSES,
  },
  { path: 'subject.bookingNumber', label: 'Booking', type: 'text', icon: IconTicket },
  { path: 'subject.customerName', label: 'Traveller', type: 'text', icon: IconUser },
  { path: 'subject.departureCode', label: 'Departure', type: 'text', icon: IconCalendarEvent },
  { path: 'subject.amount', label: 'Amount', type: 'number', icon: IconCoins },
  { path: 'subject.paidAmount', label: 'Paid', type: 'number', icon: IconCreditCard },
  { path: 'subject.refundedAmount', label: 'Refunded', type: 'number', icon: IconArrowBackUp },
  { path: 'subject.createdAt', label: 'Created', type: 'date', icon: IconCalendar },
];

const SPEC: ListSpec<Listed, FilterPaths['payments'], SortKeys['payments']> = {
  name: 'payment',
  recordType: PAYMENT,
  icon: IconCreditCard,
  title: 'Payments',
  allLabel: 'All payments',
  permission: 'tms.booking.view',
  emptyTitle: 'No payments yet',
  emptyText: 'Invoices asked for bookings show here.',
  fields: FIELDS,
  sortable: ['createdAt', 'amount', 'paidAmount', 'refundedAmount'],
  records: 'payments',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: STATUSES,
  rowName: (row) => row.bookingNumber,
  summary: (row) => `${row.customerName} · ${money(row.amount, row.currency)}`,
};

/**
 * Every booking's invoices in one place, to follow what is paid, what is still out and how
 * refunds went: each opens in the side panel, with the way to its booking, where staff ask to
 * pay, record a transfer or refund.
 */
export const PaymentsPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.payments.listAll.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
