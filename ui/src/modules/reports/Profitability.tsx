import {
  IconAlertTriangle,
  IconCash,
  IconCoins,
  IconReceipt,
  IconTruckDelivery,
} from '@tabler/icons-react';
import { toAmountInput, ToggleGroup } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { ErrorText, Section, Stat } from '~/components/Page.tsx';
import { money } from '~/lib/format.ts';
import { DETAILED, type Row, share, SUMMARY, unrecorded } from './columns.tsx';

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

/** The period's revenue, cost, margin and cash, per currency. */
const Totals = ({ rows }: { rows: Row[] }) => {
  const { t } = useTranslation('tms');
  const byCurrency = Map.groupBy(rows, (row) => row.currency);

  return [...byCurrency].map(([currency, group]) => {
    const total = (pick: (row: Row) => number | null) =>
      group.reduce((sum, row) => sum + (pick(row) ?? 0), 0);

    const sum = (pick: (row: Row) => number | null) => money(total(pick), currency);
    const margin = total((row) => row.margin);

    return (
      <div key={currency} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          icon={IconReceipt}
          tone="info"
          label={t('Revenue')}
          value={sum((row) => row.revenue)}
          hint={t('Commission {{amount}}', { amount: sum((row) => row.commission) })}
        />
        <Stat
          icon={IconTruckDelivery}
          tone="warning"
          label={t('Cost')}
          value={sum((row) => row.cost)}
          hint={t('Planned {{amount}}', { amount: sum((row) => row.plannedCost) })}
        />
        <Stat
          icon={IconCoins}
          tone={margin < 0 ? 'danger' : 'success'}
          label={t('Forecast margin')}
          value={money(margin, currency)}
          hint={t('{{share}}% of revenue', {
            share: share(
              margin,
              total((row) => row.revenue),
            ),
          })}
        />
        <Stat
          icon={IconCash}
          tone="neutral"
          label={t('Cash received')}
          value={sum((row) => row.paid)}
          hint={t('Supplier payables {{amount}}', {
            amount: sum((row) => row.outstandingPayables),
          })}
        />
      </div>
    );
  });
};

/** A notice the figures need a look before anyone relies on them. */
const Caution = ({ children }: { children: string }) => (
  <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm text-warning-text">
    <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
    {children}
  </p>
);

export const ProfitabilityCsv = ({ name, rows }: { name: string; rows: Row[] }) => (
  <ExportCsv name={`profit-${name}`} header={HEADER} rows={rows.map(exported)} />
);

type View = 'summary' | 'detailed';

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
  const [view, setView] = useState<View>('summary');
  const late = rows.filter(unrecorded).length;

  return (
    <Section
      title={t('Profit per departure')}
      actions={
        <>
          <ToggleGroup
            variant="outline"
            size="sm"
            aria-label={t('Columns')}
            value={[view]}
            onValueChange={([next]) => {
              if (next === 'summary' || next === 'detailed') setView(next);
            }}
          >
            <ToggleGroup.Item value="summary">{t('Summary')}</ToggleGroup.Item>
            <ToggleGroup.Item value="detailed">{t('All columns')}</ToggleGroup.Item>
          </ToggleGroup>
          <ProfitabilityCsv rows={rows} name={name} />
        </>
      }
    >
      <ErrorText error={error} />
      <Totals rows={rows} />
      <p className="text-xs text-muted-foreground">
        {t('Margins use departure cost lines. Supplier payable balances are reported separately.')}
      </p>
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
      <DataList
        rows={rows}
        rowKey={(row) => row.departureId}
        columns={view === 'summary' ? SUMMARY : DETAILED}
        pending={pending}
        empty={t('No departures in this period')}
      />
    </Section>
  );
};
