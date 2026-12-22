import {
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconHash,
  IconHourglass,
  IconMap,
  IconNotes,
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
import { dateTime, day } from '~/lib/format.ts';
import { WAITLIST } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Listed = Outputs['waitlist']['listAll']['items'][number];

const STATUSES = [
  'waiting',
  'offered',
  'converted',
  'expired',
  'removed',
] as const satisfies readonly Listed['status'][];

const departureOf = (row: Listed) => `${row.departureCode} · ${day(row.startDate)}`;

const COLUMNS = [
  nameColumn<Listed>('Traveller', IconUser, WAITLIST, (row) => row.customerName, 200),
  column('startDate', 'Departure', IconCalendarEvent, departureOf, 220),
  column('tour', 'Tour', IconMap, (row: Listed) => row.tourName, 200),
  column('seats', 'Seats', IconUsers, (row: Listed) => row.seats, 80, 'end'),
  column('place', 'Place', IconHash, (row: Listed) => row.position ?? '', 110, 'end'),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: Listed) => <StatusBadge status={row.status} />,
    120,
  ),
  column(
    'offerUntil',
    'Offer until',
    IconHourglass,
    (row: Listed) =>
      row.status === 'offered' && row.offerExpiresAt ? dateTime(row.offerExpiresAt) : '',
    150,
  ),
  column('note', 'Note', IconNotes, (row: Listed) => row.note, 200),
  column('createdAt', 'Joined', IconCalendar, (row: Listed) => dateTime(row.createdAt), 150),
];

const FIELDS: ListField<FilterPaths['waitlist']>[] = [
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: STATUSES,
  },
  { path: 'subject.customerName', label: 'Traveller', type: 'text', icon: IconUser },
  { path: 'subject.departureCode', label: 'Departure', type: 'text', icon: IconCalendarEvent },
  { path: 'subject.tourName', label: 'Tour', type: 'text', icon: IconMap },
  { path: 'subject.startDate', label: 'Start date', type: 'date', icon: IconCalendar },
  { path: 'subject.seats', label: 'Seats', type: 'number', icon: IconUsers },
  { path: 'subject.createdAt', label: 'Joined', type: 'date', icon: IconCalendar },
];

const SPEC: ListSpec<Listed, FilterPaths['waitlist'], SortKeys['waitlist']> = {
  name: 'waitlist',
  recordType: WAITLIST,
  icon: IconHourglass,
  title: 'Waitlist',
  allLabel: 'All waiting',
  newLabel: 'Add to waitlist',
  permission: 'tms.booking.manage',
  emptyTitle: 'Nobody is waiting',
  emptyText: 'Travellers waiting for seats on a full departure show here.',
  fields: FIELDS,
  sortable: ['createdAt', 'startDate', 'seats'],
  records: 'waitlist',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: STATUSES,
  rowName: (row) => row.customerName,
  summary: (row) => `${departureOf(row)} · ${row.tourName}`,
};

/**
 * Every departure's waitlist in one place, to see who waits for seats and whose offer runs out:
 * each opens in the side panel, where staff offer seats, book or take a traveller out of line.
 */
export const WaitlistPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.waitlist.listAll.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
