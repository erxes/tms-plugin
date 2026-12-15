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
import type { SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, nameColumn } from '~/components/Columns.tsx';
import { PlainListPage, usePlainListParams } from '~/components/PlainListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day, money } from '~/lib/format.ts';
import { pagesOf } from '~/lib/paging.ts';
import { BOOKING } from '~/lib/records.ts';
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

const SORTABLE = [
  'createdAt',
  'amount',
  'paidAmount',
  'refundedAmount',
] as const satisfies readonly SortKeys['payments'][];

/** How the payment's latest refund went, in staff's words. */
const REFUNDS = {
  pending: { text: 'Refund sent', variant: 'info' },
  uncertain: { text: 'Refund unconfirmed', variant: 'warning' },
  succeeded: { text: 'Refund done', variant: 'success' },
  rejected: { text: 'Refund refused', variant: 'destructive' },
} as const satisfies Record<NonNullable<Listed['refundStatus']>, object>;

const LatestRefund = ({ status }: { status: Listed['refundStatus'] }) => {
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
  nameColumn<Listed>(
    'Booking',
    IconTicket,
    BOOKING,
    (row) => row.bookingNumber,
    150,
    (row) => row.bookingId,
  ),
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

/**
 * Every booking's invoices in one place, to follow what is paid, what is still out and how
 * refunds went: each opens its booking, where staff ask to pay, record a transfer or refund.
 */
export const PaymentsPage = () => {
  const params = usePlainListParams(STATUSES, SORTABLE);

  const query = useInfiniteQuery(
    orpc.payments.listAll.infiniteOptions(pagesOf({ ...params.input, limit: 50 })),
  );

  return (
    <PlainListPage
      name="payments"
      icon={IconCreditCard}
      title="Payments"
      allLabel="All payments"
      statuses={STATUSES}
      params={params}
      columns={COLUMNS}
      query={query}
      emptyText="Invoices asked for bookings show here."
    />
  );
};
