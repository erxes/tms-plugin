import {
  IconAlertTriangle,
  IconBuildingStore,
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconHash,
  IconMap2,
  IconMessageCircleX,
  IconTicket,
  IconUser,
  IconUserStar,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type ListField, ListPage, type ListSpec, useListParams } from '~/components/ListPage.tsx';
import { pagesOf } from '~/lib/paging.ts';
import type { BookingListed } from '~/lib/api.ts';
import { BOOKING_CHANNELS, BOOKING_STATUSES } from '~/lib/options.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { BookingBulk } from './BookingBulk.tsx';
import { BOOKING_TABLE, bookingSummary } from './columns.tsx';

const FIELDS: ListField<FilterPaths['bookings']>[] = [
  { path: 'subject.number', label: 'Booking', type: 'text', icon: IconHash },
  { path: 'subject.customerName', label: 'Customer name', type: 'text', icon: IconUser },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: BOOKING_STATUSES,
  },
  {
    path: 'subject.channel',
    label: 'Sold through',
    type: 'select',
    icon: IconBuildingStore,
    options: BOOKING_CHANNELS,
  },
  { path: 'subject.channelName', label: 'Channel', type: 'text', icon: IconBuildingStore },
  { path: 'subject.agentName', label: 'Agent', type: 'text', icon: IconUserStar },
  { path: 'subject.customerId', label: 'Customer', type: 'customer' },
  { path: 'subject.tourName', label: 'Tour', type: 'text', icon: IconMap2 },
  { path: 'subject.departureCode', label: 'Departure', type: 'text', icon: IconCalendarEvent },
  { path: 'subject.startDate', label: 'Starts', type: 'date', icon: IconCalendarEvent },
  { path: 'subject.createdAt', label: 'Booked', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
  { path: 'subject.overdue', label: 'Overdue amount', type: 'number', icon: IconAlertTriangle },
  {
    path: 'subject.cancellationRequested',
    label: 'Cancellation requested',
    type: 'boolean',
    icon: IconMessageCircleX,
  },
];

const SPEC: ListSpec<BookingListed, FilterPaths['bookings'], SortKeys['bookings']> = {
  name: 'booking',
  recordType: BOOKING,
  icon: IconTicket,
  title: 'Bookings',
  allLabel: 'All bookings',
  newLabel: 'New booking',
  permission: 'tms.booking.manage',
  emptyTitle: 'No bookings yet',
  emptyText: 'Bookings made here, by agents and through sales channels show here.',
  fields: FIELDS,
  sortable: ['name', 'total', 'createdAt'],
  records: 'bookings',
  columns: BOOKING_TABLE,
  status: (row) => row.status,
  statuses: BOOKING_STATUSES,
  rowName: (row) => row.number,
  summary: bookingSummary,
};

export const BookingsPage = () => {
  const [channel] = useChannel();
  const input = pagesOf({ ...useListParams(SPEC.sortable), channelId: channel ?? undefined });

  return (
    <ListPage
      spec={SPEC}
      query={useInfiniteQuery(orpc.bookings.list.infiniteOptions(input))}
      bulk={BookingBulk}
    />
  );
};
