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
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, nameColumn } from '~/components/Columns.tsx';
import { ContactName } from '~/components/ContactName.tsx';
import { PlainListPage, usePlainListParams } from '~/components/PlainListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime, day } from '~/lib/format.ts';
import { pagesOf } from '~/lib/paging.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Listed = Outputs['waitlist']['listAll']['items'][number];

const STATUSES = [
  'waiting',
  'offered',
  'converted',
  'expired',
  'removed',
] as const satisfies readonly Listed['status'][];

const COLUMNS = [
  nameColumn<Listed>(
    'Departure',
    IconCalendarEvent,
    DEPARTURE,
    (row) => `${row.departureCode} · ${day(row.startDate)}`,
    280,
    (row) => row.departureId,
  ),
  column(
    'traveller',
    'Traveller',
    IconUser,
    (row: Listed) => <ContactName kind="customer" id={row.customerId} name={row.customerName} />,
    180,
  ),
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

/**
 * Every departure's waitlist in one place, to see who waits for seats and whose offer runs out:
 * each opens its departure, where staff offer seats, book or take a traveller out of line.
 */
export const WaitlistPage = () => {
  const params = usePlainListParams(STATUSES, []);

  const query = useInfiniteQuery(
    orpc.waitlist.listAll.infiniteOptions(
      pagesOf({ status: params.input.status, search: params.input.search, limit: 50 }),
    ),
  );

  return (
    <PlainListPage
      name="waitlist"
      icon={IconHourglass}
      title="Waitlist"
      allLabel="In line"
      statuses={STATUSES}
      params={params}
      columns={COLUMNS}
      query={query}
      emptyText="Travellers waiting for seats on a full departure show here."
    />
  );
};
