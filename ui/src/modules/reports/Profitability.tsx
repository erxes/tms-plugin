import { IconAlertTriangle } from '@tabler/icons-react';
import { Badge, ToggleGroup, toAmountInput } from 'erxes-ui';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { Section } from '~/components/Page.tsx';
import { DETAILED, PAYMENTS, PAYABLES, type Row, SUMMARY, unrecorded } from './columns.tsx';
import { CalculationHelp, ReportTotals } from './ReportTotals.tsx';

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

/** A notice the figures need a look before anyone relies on them. */
const Caution = ({ children }: { children: string }) => (
  <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning-text">
    <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
    {children}
  </p>
);

export const ProfitabilityCsv = ({ name, rows }: { name: string; rows: Row[] }) => (
  <ExportCsv name={`profit-${name}`} header={HEADER} rows={rows.map(exported)} />
);

const views = ['summary', 'payments', 'detailed'] as const;
const columns = { summary: SUMMARY, payments: PAYMENTS, detailed: DETAILED };
const viewParser = parseAsStringLiteral(views).withDefault('summary');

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
  const [view, setView] = useQueryState('columns', viewParser);
  const late = rows.filter(unrecorded).length;

  const visible = rows.some((row) => row.outstandingPayables !== null)
    ? columns[view]
    : columns[view].filter((column) => column !== PAYABLES);

  return (
    <Section
      compact
      title={t('Profit per departure')}
      actions={
        <>
          <CalculationHelp />
          <ProfitabilityCsv rows={rows} name={name} />
        </>
      }
    >
      {rows.some((row) => row.fxReviewCosts > 0) && (
        <Caution>{t('Some totals use legacy exchange rates that need review.')}</Caution>
      )}
      {late > 0 && (
        <Caution>
          {t('{{count}} completed departures still have planned costs without an actual amount.', {
            count: late,
          })}
        </Caution>
      )}
      <ReportTotals rows={rows} />
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <h3 className="flex items-center gap-1.5 text-xs font-medium">
            {t('Departures')}
            <Badge variant="secondary" size="sm">
              {rows.length}
            </Badge>
          </h3>
          <ToggleGroup
            variant="outline"
            size="sm"
            aria-label={t('Columns')}
            value={[view]}
            onValueChange={([next]) => {
              const chosen = views.find((item) => item === next);

              if (chosen) void setView(chosen);
            }}
          >
            <ToggleGroup.Item value="summary">{t('Summary')}</ToggleGroup.Item>
            <ToggleGroup.Item value="payments">{t('Payments')}</ToggleGroup.Item>
            <ToggleGroup.Item value="detailed">{t('All columns')}</ToggleGroup.Item>
          </ToggleGroup>
        </div>
      )}
      <DataList
        compact
        rows={rows}
        rowKey={(row) => row.departureId}
        columns={visible}
        pending={pending}
        error={error}
        empty={t('No departures in this period')}
      />
    </Section>
  );
};
