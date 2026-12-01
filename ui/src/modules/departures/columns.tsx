import {
  IconCalendarEvent,
  IconChecklist,
  IconCircleCheck,
  IconHourglass,
  IconPlane,
  IconUsers,
} from '@tabler/icons-react';
import { YesNo } from '~/components/Cells.tsx';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import type { Column } from '~/components/DataList.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { Badge } from 'erxes-ui';
import type { Departure, DepartureListed } from '~/lib/api.ts';
import { day } from '~/lib/format.ts';
import { DEPARTURE } from '~/lib/records.ts';

const starts = (row: Departure) => day(row.startDate);
const status = (row: Departure) => <StatusBadge status={row.status} />;
const seats = (row: Departure) => `${row.confirmedSeats} + ${row.heldSeats} / ${row.capacity}`;
const ready = (row: Departure) => <YesNo value={row.readyAt !== null} />;

const waiting = (row: DepartureListed) =>
  row.waitlisted > 0 && <Badge variant="warning">{row.waitlisted}</Badge>;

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

export const DEPARTURE_TABLE = [
  nameColumn<DepartureListed>('Departure', IconPlane, DEPARTURE, (row) => row.code, 180),
  column<DepartureListed>('startDate', 'Starts', IconCalendarEvent, starts, 140),
  column<DepartureListed>('endDate', 'Ends', IconCalendarEvent, (row) => day(row.endDate), 140),
  column<DepartureListed>('status', 'Status', IconCircleCheck, status, 130),
  column<DepartureListed>('seats', 'Seats taken', IconUsers, seats, 140, 'end'),
  column<DepartureListed>('waitlisted', 'Waitlist', IconHourglass, waiting, 110, 'end'),
  column<DepartureListed>('ready', 'Ready', IconChecklist, ready, 100),
  memberColumn('createdBy', 'Created by', (row: DepartureListed) => row.createdBy),
];

export const departureSummary = (row: Departure) => `${starts(row)} · ${seats(row)}`;
