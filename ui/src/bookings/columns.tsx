import { RowLink } from '../components/Cells.tsx';
import type { Column } from '../components/DataList.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { BookingListed } from '../lib/api.ts';
import { day, label, money } from '../lib/format.ts';

const balance = (row: BookingListed) => row.totalAmount - row.paidAmount + row.refundedAmount;

export const BOOKING_COLUMNS: Column<BookingListed>[] = [
  {
    header: 'Booking',
    cell: (row) => <RowLink to={`/tms/bookings/${row.id}`}>{row.number}</RowLink>,
  },
  { header: 'Contact', cell: (row) => row.contactName },
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Departure', cell: (row) => `${row.departureCode} · ${day(row.startDate)}` },
  { header: 'Channel', cell: (row) => label(row.channel) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Total', cell: (row) => money(row.totalAmount, row.currency) },
  { header: 'To pay', cell: (row) => money(Math.max(balance(row), 0), row.currency) },
];
