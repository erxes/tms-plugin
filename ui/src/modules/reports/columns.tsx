import { cn } from 'erxes-ui';
import type { Column } from '~/components/DataList.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { DEPARTURE } from '~/lib/records.ts';

export type Row = Outputs['reports']['profitability'][number];

export const unrecorded = (row: Row) => row.status === 'completed' && row.unrecordedCosts > 0;

/** An amount in the row's currency; zero is greyed, and a `signed` loss is red. */
const Amount = ({
  value,
  currency,
  signed = false,
}: {
  value: number;
  currency: string;
  signed?: boolean;
}) => (
  <span
    className={cn(
      'tabular-nums',
      value === 0 && 'text-muted-foreground',
      signed && value < 0 && 'text-destructive-text',
    )}
  >
    {money(value, currency)}
  </span>
);

const amountCell =
  (pick: (row: Row) => number, signed = false) =>
  (row: Row) => <Amount value={pick(row)} currency={row.currency} signed={signed} />;

const knownCell =
  (pick: (row: Row) => number | null, signed = false) =>
  (row: Row) => {
    const value = pick(row);

    return value === null ? '' : <Amount value={value} currency={row.currency} signed={signed} />;
  };

export const share = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : 0;

const DEPARTURE_CELL: Column<Row> = {
  header: 'Departure',
  cell: (row) => (
    <span className="flex max-w-48 min-w-0 flex-col">
      <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
        {row.code}
      </RecordLink>
      <span
        className="truncate text-xs text-muted-foreground"
        title={`${day(row.startDate)} · ${row.tourName}`}
      >
        {day(row.startDate)} · <span>{row.tourName}</span>
      </span>
    </span>
  ),
};

const STARTS: Column<Row> = { header: 'Starts', cell: (row) => day(row.startDate) };

const STATUS: Column<Row> = {
  header: 'Status',
  cell: (row) => <StatusBadge status={row.status} />,
};

const PASSENGERS: Column<Row> = {
  header: 'Passengers',
  cell: (row) => `${row.passengers} / ${row.capacity}`,
  align: 'end',
};

const REVENUE: Column<Row> = {
  header: 'Confirmed booking value',
  cell: amountCell((row) => row.revenue),
  align: 'end',
};

const FORECAST: Column<Row> = {
  header: 'Forecast margin',
  cell: (row) => (
    <span className="flex items-baseline justify-end gap-1.5">
      <Amount value={row.margin} currency={row.currency} signed />
      {row.revenue > 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {share(row.margin, row.revenue)}%
        </span>
      )}
    </span>
  ),
  align: 'end',
};

const CASH: Column<Row> = {
  header: 'Net cash received',
  cell: amountCell((row) => row.paid),
  align: 'end',
};

const PAYABLES: Column<Row> = {
  header: 'Outstanding supplier payables',
  cell: knownCell((row) => row.outstandingPayables),
  align: 'end',
};

/** The columns most people read: who travels, what they pay and what is left. */
export const SUMMARY: Column<Row>[] = [
  DEPARTURE_CELL,
  STATUS,
  PASSENGERS,
  REVENUE,
  { header: 'Cost', cell: amountCell((row) => row.cost), align: 'end' },
  FORECAST,
  CASH,
  PAYABLES,
];

/** Every figure the report has, as the CSV has them. */
export const DETAILED: Column<Row>[] = [
  DEPARTURE_CELL,
  STARTS,
  STATUS,
  PASSENGERS,
  REVENUE,
  { header: 'Commission', cell: amountCell((row) => row.commission), align: 'end' },
  { header: 'Issued invoice value', cell: amountCell((row) => row.invoiced), align: 'end' },
  CASH,
  PAYABLES,
  { header: 'Planned cost', cell: amountCell((row) => row.plannedCost), align: 'end' },
  { header: 'Actual so far', cell: knownCell((row) => row.actualCost), align: 'end' },
  {
    header: 'Costs not recorded',
    cell: (row) =>
      row.unrecordedCosts ? (
        <span className={unrecorded(row) ? 'font-medium text-destructive-text' : undefined}>
          {row.unrecordedCosts}
        </span>
      ) : (
        ''
      ),
    align: 'end',
  },
  { header: 'Planned margin', cell: amountCell((row) => row.plannedMargin, true), align: 'end' },
  { header: 'Actual margin', cell: knownCell((row) => row.actualMargin, true), align: 'end' },
  FORECAST,
  { header: 'Cost variance', cell: knownCell((row) => row.costVariance, true), align: 'end' },
  { header: 'FX review lines', cell: (row) => row.fxReviewCosts || '', align: 'end' },
];
