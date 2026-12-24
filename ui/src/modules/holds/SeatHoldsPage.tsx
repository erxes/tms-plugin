import {
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconClockHour4,
  IconHandStop,
  IconLink,
  IconMap,
  IconTicket,
  IconUsers,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { RecordTableInlineCell, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day } from '~/lib/format.ts';
import { BOOKING, HOLD } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { holdState, useReleaseItem } from './HoldPanel.tsx';

type Listed = Outputs['holds']['listAll']['items'][number];

const STATES = ['live', 'lapsed', 'confirmed', 'released'] as const;

/** What keeps the seats: a booking being made, a waitlist offer or a channel's cart. */
const KeptBy = ({ hold }: { hold: Listed }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();
  const { bookingId } = hold;

  if (bookingId) {
    return (
      <RecordTableInlineCell.Anchor
        onClick={() => open({ contentType: BOOKING, contentId: bookingId })}
      >
        {hold.bookingNumber}
      </RecordTableInlineCell.Anchor>
    );
  }

  if (hold.waitlistId) return t('Waitlist offer');

  return hold.channelName ?? '';
};

const HoldMenu = ({ hold }: { hold: Listed }) => (
  <RecordRowMenu recordType={HOLD} id={hold.id} actions={[useReleaseItem(hold)]} />
);

const departureOf = (row: Listed) => `${row.departureCode} · ${day(row.startDate)}`;

const COLUMNS = [
  nameColumn<Listed>('Departure', IconCalendarEvent, HOLD, departureOf, 240),
  column('tour', 'Tour', IconMap, (row: Listed) => row.tourName, 200),
  column('seats', 'Seats', IconUsers, (row: Listed) => row.seats, 80, 'end'),
  column('keptBy', 'Kept by', IconLink, (row: Listed) => <KeptBy hold={row} />, 160),
  column(
    'status',
    'Status',
    IconCircleCheck,
    (row: Listed) => <StatusBadge status={holdState(row)} />,
    120,
  ),
  column('expiresAt', 'Expires', IconClockHour4, (row: Listed) => dateTime(row.expiresAt), 150),
  column('createdAt', 'Created', IconCalendar, (row: Listed) => dateTime(row.createdAt), 150),
  memberColumn('createdBy', 'Created by', (row: Listed) => row.createdBy),
];

const FIELDS: ListField<FilterPaths['holds']>[] = [
  {
    path: 'subject.state',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: STATES,
  },
  { path: 'subject.departureCode', label: 'Departure', type: 'text', icon: IconCalendarEvent },
  { path: 'subject.tourName', label: 'Tour', type: 'text', icon: IconMap },
  { path: 'subject.bookingNumber', label: 'Booking', type: 'text', icon: IconTicket },
  { path: 'subject.seats', label: 'Seats', type: 'number', icon: IconUsers },
  { path: 'subject.expiresAt', label: 'Expires', type: 'date', icon: IconClockHour4 },
  { path: 'subject.createdAt', label: 'Created', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<Listed, FilterPaths['holds'], SortKeys['holds']> = {
  name: 'hold',
  recordType: HOLD,
  icon: IconHandStop,
  title: 'Seat holds',
  allLabel: 'All holds',
  newLabel: 'Hold seats',
  permission: 'tms.booking.manage',
  emptyTitle: 'No seat holds',
  emptyText: "Seats kept for a booking being made, a waitlist offer or a channel's cart show here.",
  fields: FIELDS,
  sortable: ['createdAt', 'expiresAt', 'seats'],
  records: 'seat holds',
  columns: COLUMNS,
  status: holdState,
  statuses: STATES,
  rowName: departureOf,
  summary: (row) => `${row.tourName} · ${row.seats}`,
  menu: (row) => <HoldMenu hold={row} />,
};

/**
 * Every departure's seat holds in one place: seats kept for a booking being made, a waitlist offer
 * or a channel's cart, and until when. Staff hold seats themselves or release a live hold.
 */
export const SeatHoldsPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.holds.listAll.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
