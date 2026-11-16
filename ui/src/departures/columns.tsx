import { YesNo } from '../components/Cells.tsx';
import type { Column } from '../components/DataList.tsx';
import { RecordLink } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { Departure } from '../lib/api.ts';
import { day } from '../lib/format.ts';
import { DEPARTURE } from '../lib/records.ts';

/** Departures in a list: seats as confirmed + held of capacity. */
export const DEPARTURE_COLUMNS: Column<Departure>[] = [
  {
    header: 'Departure',
    cell: (row) => (
      <RecordLink contentType={DEPARTURE} contentId={row.id}>
        {row.code}
      </RecordLink>
    ),
  },
  { header: 'Starts', cell: (row) => day(row.startDate) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Seats taken',
    cell: (row) => `${row.confirmedSeats} + ${row.heldSeats} / ${row.capacity}`,
  },
  { header: 'Ready', cell: (row) => <YesNo value={row.readyAt !== null} /> },
];
