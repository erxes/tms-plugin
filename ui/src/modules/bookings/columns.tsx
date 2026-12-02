import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCash,
  IconCircleCheck,
  IconCoins,
  IconMap2,
  IconTicket,
  IconUser,
} from '@tabler/icons-react';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, nameColumn } from '~/components/Columns.tsx';
import { ContactName } from '~/components/ContactName.tsx';
import type { Column } from '~/components/DataList.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { BookingListed } from '~/lib/api.ts';
import { day, label, money } from '~/lib/format.ts';
import { BOOKING } from '~/lib/records.ts';

const ToPay = ({ row }: { row: BookingListed }) => {
  const { t } = useTranslation('tms');

  if (row.refundDue > 0) {
    return t('Refund due {{amount}}', { amount: money(row.refundDue, row.currency) });
  }

  return (
    <span className="flex items-center gap-2">
      {money(row.toPay, row.currency)}
      {row.overdue > 0 && (
        <Badge variant="destructive">
          {t('{{amount}} overdue', { amount: money(row.overdue, row.currency) })}
        </Badge>
      )}
    </span>
  );
};

const customer = (row: BookingListed) => (
  <ContactName kind="customer" id={row.customerId} name={row.customerName} />
);

const departure = (row: BookingListed) => `${row.departureCode} · ${day(row.startDate)}`;
const channel = (row: BookingListed) => row.channelName ?? label(row.channel);
const status = (row: BookingListed) => <StatusBadge status={row.status} />;
const total = (row: BookingListed) => money(row.totalAmount, row.currency);
const toPay = (row: BookingListed) => <ToPay row={row} />;

export const BOOKING_COLUMNS: Column<BookingListed>[] = [
  {
    header: 'Booking',
    cell: (row) => (
      <RecordLink contentType={BOOKING} contentId={row.id}>
        {row.number}
      </RecordLink>
    ),
  },
  { header: 'Customer', cell: customer },
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Departure', cell: departure },
  { header: 'Channel', cell: channel },
  { header: 'Status', cell: status },
  { header: 'Total', cell: total, align: 'end' },
  { header: 'To pay', cell: toPay, align: 'end' },
];

export const BOOKING_TABLE = [
  nameColumn<BookingListed>('Booking', IconTicket, BOOKING, (row) => row.number, 110),
  column('customer', 'Customer', IconUser, customer, 140),
  column('tour', 'Tour', IconMap2, (row: BookingListed) => row.tourName, 150),
  column(
    'departure',
    'Departure',
    IconCalendarEvent,
    (row: BookingListed) => day(row.startDate),
    110,
  ),
  column('status', 'Status', IconCircleCheck, status, 100),
  column('total', 'Total', IconCoins, total, 110, 'end'),
  column('toPay', 'To pay', IconCash, toPay, 120, 'end'),
  column('channel', 'Channel', IconBuildingStore, channel, 90),
];

export const bookingSummary = (row: BookingListed) =>
  [row.customerName, row.tourName, departure(row), total(row)].filter(Boolean).join(' · ');
