import { useTranslation } from 'react-i18next';
import { ContactName } from '../components/ContactName.tsx';
import type { Column } from '../components/DataList.tsx';
import { RecordLink } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { BookingListed } from '../lib/api.ts';
import { day, label, money } from '../lib/format.ts';
import { BOOKING } from '../lib/records.ts';

const ToPay = ({ row }: { row: BookingListed }) => {
  const { t } = useTranslation('tms');

  return row.refundDue > 0
    ? t('Refund due {{amount}}', { amount: money(row.refundDue, row.currency) })
    : money(row.toPay, row.currency);
};

export const BOOKING_COLUMNS: Column<BookingListed>[] = [
  {
    header: 'Booking',
    cell: (row) => (
      <RecordLink contentType={BOOKING} contentId={row.id}>
        {row.number}
      </RecordLink>
    ),
  },
  {
    header: 'Customer',
    cell: (row) => <ContactName kind="customer" id={row.customerId} name={row.customerName} />,
  },
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Departure', cell: (row) => `${row.departureCode} · ${day(row.startDate)}` },
  { header: 'Channel', cell: (row) => row.channelName ?? label(row.channel) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Total', cell: (row) => money(row.totalAmount, row.currency) },
  { header: 'To pay', cell: (row) => <ToPay row={row} /> },
];
