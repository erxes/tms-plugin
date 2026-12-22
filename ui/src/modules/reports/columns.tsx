import { cn } from 'erxes-ui';
import type { Column } from '~/components/DataList.tsx';
import { ShareBar, SEAT_FILLS } from '~/components/ShareBar.tsx';
import { MarginRate } from './ReportTotals.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, reportMoney } from '~/lib/format.ts';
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
    {reportMoney(value, currency)}
  </span>
);

const amountCell =
  (pick: (row: Row) => number, signed = false) =>
  (row: Row) => <Amount value={pick(row)} currency={row.currency} signed={signed} />;

const knownCell =
  (pick: (row: Row) => number | null, signed = false) =>
  (row: Row) => {
    const value = pick(row);

    return value === null ? '—' : <Amount value={value} currency={row.currency} signed={signed} />;
  };

const DEPARTURE_CELL: Column<Row> = {
  header: 'Departure',
  cell: (row) => (
    <span className="flex min-w-0 max-w-64 flex-col gap-0.5 py-1">
      <span className="truncate" title={row.tourName}>
        {row.tourName}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-2xs text-muted-foreground">
        <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
          {row.code}
        </RecordLink>
        <time dateTime={row.startDate} title={day(row.startDate)}>
          {row.startDate}
        </time>
      </span>
    </span>
  ),
};

const STATUS: Column<Row> = {
  header: 'Status',
  cell: (row) => <StatusBadge status={row.status} />,
};

const PASSENGERS: Column<Row> = {
  header: 'Passengers',
  cell: (row) => (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <ShareBar
        className="h-1.5 w-10"
        total={row.capacity}
        parts={[{ key: 'sold', value: row.passengers, fill: SEAT_FILLS.sold }]}
      />
      {row.passengers} / {row.capacity}
    </span>
  ),
  align: 'end',
};

const REVENUE: Column<Row> = {
  header: 'Revenue',
  cell: amountCell((row) => row.revenue),
  align: 'end',
};

const FORECAST: Column<Row> = {
  header: 'Forecast margin',
  cell: (row) => (
    <span className="flex flex-wrap items-center gap-1.5 md:flex-nowrap md:justify-end">
      <Amount value={row.margin} currency={row.currency} signed />
      <MarginRate margin={row.margin} revenue={row.revenue} />
    </span>
  ),
  align: 'end',
};

const CASH: Column<Row> = {
  header: 'Net cash received',
  cell: amountCell((row) => row.paid),
  align: 'end',
};

export const PAYABLES: Column<Row> = {
  header: 'Outstanding supplier payables',
  cell: knownCell((row) => row.outstandingPayables),
  align: 'end',
};

const COMMISSION: Column<Row> = {
  header: 'Commission',
  cell: amountCell((row) => row.commission),
  align: 'end',
};

const COST: Column<Row> = { header: 'Cost', cell: amountCell((row) => row.cost), align: 'end' };

export const SUMMARY: Column<Row>[] = [
  DEPARTURE_CELL,
  STATUS,
  PASSENGERS,
  REVENUE,
  COMMISSION,
  COST,
  FORECAST,
];

const CASH_FLOW: Column<Row>[] = [
  { header: 'Issued invoice value', cell: amountCell((row) => row.invoiced), align: 'end' },
  { header: 'Cash received', cell: amountCell((row) => row.cashReceived), align: 'end' },
  { header: 'Cash refunds', cell: amountCell((row) => row.cashRefunded), align: 'end' },
  CASH,
  PAYABLES,
];

export const PAYMENTS = [DEPARTURE_CELL, ...CASH_FLOW];

/** Every figure the report has, as the CSV has them. */
export const DETAILED: Column<Row>[] = [
  DEPARTURE_CELL,
  STATUS,
  PASSENGERS,
  REVENUE,
  COMMISSION,
  ...CASH_FLOW,
  COST,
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
