import {
  IconCalendarEvent,
  IconChecklist,
  IconCircleCheck,
  IconHourglass,
  IconMap2,
  IconPlane,
  IconUsers,
} from '@tabler/icons-react';
import { YesNo } from '~/components/Cells.tsx';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import type { Column } from '~/components/DataList.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { SEAT_FILLS, ShareBar } from '~/components/ShareBar.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Departure, DepartureListed } from '~/lib/api.ts';
import { day } from '~/lib/format.ts';
import { DEPARTURE } from '~/lib/records.ts';

const starts = (row: Departure) => day(row.startDate);
const status = (row: Departure) => <StatusBadge status={row.status} />;

/** Sold of capacity; held seats are named only when there are some. */
const seats = (row: Departure) =>
  `${row.confirmedSeats}${row.heldSeats > 0 ? ` + ${row.heldSeats}` : ''} / ${row.capacity}`;

const ready = (row: Departure) => <YesNo value={row.readyAt !== null} />;

const waiting = (row: DepartureListed) =>
  row.waitlisted > 0 && <Badge variant="warning">{row.waitlisted}</Badge>;

/** How full a departure is: a bar of sold and held seats, and sold of capacity beside it. */
const SeatFill = ({ row }: { row: DepartureListed }) => {
  const { t } = useTranslation('tms');

  return (
    <span
      className="flex w-full items-center gap-2"
      title={t('{{sold}} sold, {{held}} held, {{capacity}} seats', {
        sold: row.confirmedSeats,
        held: row.heldSeats,
        capacity: row.capacity,
      })}
    >
      <ShareBar
        className="h-1.5 min-w-10 flex-1"
        total={row.capacity}
        parts={[
          { key: 'sold', value: row.confirmedSeats, fill: SEAT_FILLS.sold },
          { key: 'held', value: row.heldSeats, fill: SEAT_FILLS.held },
        ]}
      />
      <span className="shrink-0 text-right tabular-nums">
        {row.confirmedSeats}
        {row.heldSeats > 0 && <span className="text-warning-text">+{row.heldSeats}</span>}
        <span className="text-muted-foreground">/{row.capacity}</span>
      </span>
    </span>
  );
};

export const DEPARTURE_COLUMNS: Column<Departure>[] = [
  {
    header: 'Departure',
    cell: (row) => (
      <RecordLink contentType={DEPARTURE} contentId={row.id}>
        {row.code}
      </RecordLink>
    ),
  },
  { header: 'Starts', cell: starts },
  { header: 'Status', cell: status },
  { header: 'Seats taken', cell: seats, align: 'end' },
  { header: 'Ready', cell: ready },
];

const CODE = nameColumn<DepartureListed>('Departure', IconPlane, DEPARTURE, (row) => row.code, 180);
const STARTS = column<DepartureListed>('startDate', 'Starts', IconCalendarEvent, starts, 140);
const STATUS = column<DepartureListed>('status', 'Status', IconCircleCheck, status, 130);

const SEATS = column<DepartureListed>(
  'seats',
  'Seats taken',
  IconUsers,
  (row) => <SeatFill row={row} />,
  170,
);

const WAITLIST = column<DepartureListed>(
  'waitlisted',
  'Waitlist',
  IconHourglass,
  waiting,
  120,
  'end',
);

const READY = column<DepartureListed>('ready', 'Ready', IconChecklist, ready, 100);

export const DEPARTURE_TABLE = [
  CODE,
  STARTS,
  column<DepartureListed>('endDate', 'Ends', IconCalendarEvent, (row) => day(row.endDate), 140),
  STATUS,
  SEATS,
  WAITLIST,
  READY,
  memberColumn('createdBy', 'Created by', (row: DepartureListed) => row.createdBy),
];

/** The overview's departures: which tour, when, and how full and ready each is. */
export const DEPARTURE_GLANCE = [
  CODE,
  column<DepartureListed>('tourName', 'Tour', IconMap2, (row) => row.tourName, 240),
  STARTS,
  STATUS,
  SEATS,
  WAITLIST,
  READY,
];

export const departureSummary = (row: Departure) => `${starts(row)} · ${seats(row)}`;
