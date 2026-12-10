import { IconCoins } from '@tabler/icons-react';
import { toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { ErrorText, Section, Stat } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, money } from '~/lib/format.ts';
import { DEPARTURE } from '~/lib/records.ts';

type Row = Outputs['reports']['profitability'][number];

const unrecorded = (row: Row) => row.status === 'completed' && row.unrecordedCosts > 0;

const COLUMNS: Column<Row>[] = [
  {
    header: 'Departure',
    cell: (row) => (
      <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
        {row.code}
      </RecordLink>
    ),
  },
  { header: 'Tour', cell: (row) => row.tourName },
  { header: 'Starts', cell: (row) => day(row.startDate) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Passengers', cell: (row) => `${row.passengers} / ${row.capacity}`, align: 'end' },
  {
    header: 'Confirmed booking value',
    cell: (row) => money(row.revenue, row.currency),
    align: 'end',
  },
  { header: 'Commission', cell: (row) => money(row.commission, row.currency), align: 'end' },
  {
    header: 'Issued invoice value',
    cell: (row) => money(row.invoiced, row.currency),
    align: 'end',
  },
  { header: 'Net cash received', cell: (row) => money(row.paid, row.currency), align: 'end' },
  {
    header: 'Outstanding supplier payables',
    cell: (row) =>
      row.outstandingPayables === null ? '' : money(row.outstandingPayables, row.currency),
    align: 'end',
  },
  { header: 'Planned cost', cell: (row) => money(row.plannedCost, row.currency), align: 'end' },
  {
    header: 'Actual so far',
    cell: (row) => (row.actualCost === null ? '' : money(row.actualCost, row.currency)),
    align: 'end',
  },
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
  },
  { header: 'Planned margin', cell: (row) => money(row.plannedMargin, row.currency), align: 'end' },
  {
    header: 'Actual margin',
    cell: (row) => (row.actualMargin === null ? '' : money(row.actualMargin, row.currency)),
    align: 'end',
  },
  { header: 'Forecast margin', cell: (row) => money(row.margin, row.currency), align: 'end' },
  {
    header: 'Cost variance',
    cell: (row) => (row.costVariance === null ? '' : money(row.costVariance, row.currency)),
    align: 'end',
  },
  { header: 'FX review lines', cell: (row) => row.fxReviewCosts || '', align: 'end' },
];

const HEADER = [
  'Departure',
  'Tour',
  'Starts',
  'Status',
  'Currency',
  'Passengers',
  'Capacity',
  'Revenue',
  'Commission',
  'Paid',
  'Planned cost',
  'Actual cost',
  'Costs not recorded',
  'Margin',
  'Planned margin',
  'Actual margin',
  'Cost variance',
  'FX review lines',
  'Issued invoice value',
  'Cash received',
  'Cash refunds',
  'Outstanding supplier payables',
];

const exported = (row: Row) => {
  const amount = (value: number) => toAmountInput(value, row.currency);

  return [
    row.code,
    row.tourName,
    row.startDate,
    row.status,
    row.currency,
    row.passengers,
    row.capacity,
    amount(row.revenue),
    amount(row.commission),
    amount(row.paid),
    amount(row.plannedCost),
    row.actualCost === null ? null : amount(row.actualCost),
    row.unrecordedCosts,
    amount(row.margin),
    amount(row.plannedMargin),
    row.actualMargin === null ? null : amount(row.actualMargin),
    row.costVariance === null ? null : amount(row.costVariance),
    row.fxReviewCosts,
    amount(row.invoiced),
    amount(row.cashReceived),
    amount(row.cashRefunded),
    row.outstandingPayables === null ? null : amount(row.outstandingPayables),
  ];
};

const Totals = ({ rows }: { rows: Row[] }) => {
  const { t } = useTranslation('tms');
  const byCurrency = Map.groupBy(rows, (row) => row.currency);

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {[...byCurrency].map(([currency, group]) => {
        const total = (pick: (row: Row) => number) =>
          group.reduce((sum, row) => sum + pick(row), 0);

        const sum = (pick: (row: Row) => number) => money(total(pick), currency);

        return (
          <Stat
            key={currency}
            icon={IconCoins}
            tone={total((row) => row.margin) < 0 ? 'danger' : 'success'}
            label={t('Forecast margin ({{currency}})', { currency })}
            value={sum((row) => row.margin)}
            hint={t('Revenue {{revenue}}, cost {{cost}}', {
              revenue: sum((row) => row.revenue),
              cost: sum((row) => row.cost),
            })}
          />
        );
      })}
    </div>
  );
};

export const ProfitabilityCsv = ({ name, rows }: { name: string; rows: Row[] }) => (
  <ExportCsv name={`profit-${name}`} header={HEADER} rows={rows.map(exported)} />
);

export const Profitability = ({
  rows,
  pending,
  error,
  name,
}: {
  rows: Row[];
  pending: boolean;
  error: { message: string } | null;
  name: string;
}) => {
  const { t } = useTranslation('tms');
  const late = rows.filter(unrecorded).length;

  return (
    <Section
      title={t('Profit per departure')}
      actions={<ProfitabilityCsv rows={rows} name={name} />}
    >
      <ErrorText error={error} />
      <Totals rows={rows} />
      <p className="text-sm text-muted-foreground">
        {t('Margins use departure cost lines. Supplier payable balances are reported separately.')}
      </p>
      {rows.some((row) => row.fxReviewCosts > 0) && (
        <p className="text-sm text-destructive-text">
          {t('Some totals use legacy exchange rates that need review.')}
        </p>
      )}
      {late > 0 && (
        <p className="text-sm text-destructive">
          {t('{{count}} completed departures still have planned costs without an actual amount.', {
            count: late,
          })}
        </p>
      )}
      <DataList
        rows={rows}
        rowKey={(row) => row.departureId}
        columns={COLUMNS}
        pending={pending}
        empty={t('No departures in this period')}
      />
    </Section>
  );
};
