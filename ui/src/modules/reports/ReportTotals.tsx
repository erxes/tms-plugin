import { IconCash, IconChartBar, IconInfoCircle, IconMinus, IconPlus } from '@tabler/icons-react';
import { Badge, Button, cn, Popover } from 'erxes-ui';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { percent } from '~/components/Tile.tsx';
import { reportMoney } from '~/lib/format.ts';
import { RevenueChart } from './RevenueChart.tsx';
import type { Row } from './columns.tsx';

export const CalculationHelp = () => {
  const { t } = useTranslation('tms');

  return (
    <Popover>
      <Popover.Trigger render={<Button variant="ghost" size="sm" />}>
        <IconInfoCircle />
        {t('How it works')}
      </Popover.Trigger>
      <Popover.Content align="end" className="w-72">
        <div className="flex flex-col gap-3 text-sm">
          <div>
            <p className="font-medium">{t('Forecast margin')}</p>
            <p className="text-muted-foreground">
              {t(
                'Subtract commission and costs from confirmed bookings. Each cost uses the actual amount when available, otherwise the plan.',
              )}
            </p>
          </div>
          <div>
            <p className="font-medium">{t('Net cash received')}</p>
            <p className="text-muted-foreground">
              {t(
                'Payments minus refunds for these departures, including cancelled bookings. Payment dates can fall outside the selected period.',
              )}
            </p>
          </div>
        </div>
      </Popover.Content>
    </Popover>
  );
};

const Metric = ({
  label,
  amount,
  operation,
}: {
  label: string;
  amount: string;
  operation?: 'plus' | 'minus';
}) => {
  const Sign = operation === 'plus' ? IconPlus : IconMinus;

  return (
    <div
      className={cn(
        'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs',
        !operation && 'mt-1 border-t pt-1.5',
      )}
    >
      <dt className="flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground">
        {operation && <Sign aria-hidden className="size-3.5 shrink-0" />}
        {label}
      </dt>
      <dd className="ml-auto tabular-nums">{amount}</dd>
    </div>
  );
};

const Total = ({
  name,
  value,
  loss,
  icon: Icon,
  badge,
  children,
}: {
  name: string;
  value: string;
  loss?: boolean;
  icon: typeof IconCash;
  badge?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 flex-col gap-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <Icon aria-hidden className="size-3.5" />
        {name}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('text-lg font-medium tabular-nums', loss && 'text-destructive-text')}>
          {value}
        </span>
        {badge}
      </div>
    </div>
    <dl className="flex flex-col gap-1">{children}</dl>
  </div>
);

export const MarginRate = ({ margin, revenue }: { margin: number; revenue: number }) => {
  const { t } = useTranslation('tms');

  if (revenue <= 0) return null;
  const rate = percent(margin, revenue);

  return (
    <Badge
      size="sm"
      variant={margin < 0 ? 'destructive' : margin > 0 ? 'success' : 'muted'}
      title={t('{{share}}% of revenue', { share: rate })}
    >
      {rate}%
    </Badge>
  );
};

export const ReportTotals = ({ rows }: { rows: Row[] }) => {
  const { t } = useTranslation('tms');

  return [...Map.groupBy(rows, (row) => row.currency)].map(([currency, group]) => {
    const sum = (pick: (row: Row) => number) => group.reduce((total, row) => total + pick(row), 0);
    const amount = (pick: (row: Row) => number) => reportMoney(sum(pick), currency);
    const margin = sum((row) => row.margin);
    const revenue = sum((row) => row.revenue);
    const plan = sum((row) => row.plannedCost);
    const cost = sum((row) => row.cost);
    const planned = group.some((row) => row.unrecordedCosts > 0);

    return (
      <section
        key={currency}
        aria-label={t('Totals in {{currency}}', { currency })}
        className="grid grid-cols-1 gap-2 lg:grid-cols-2"
      >
        <RevenueChart rows={group} currency={currency} />
        <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-3">
          <Total
            name={t('Forecast margin')}
            icon={IconChartBar}
            value={reportMoney(margin, currency)}
            loss={margin < 0}
            badge={
              <>
                <MarginRate margin={margin} revenue={revenue} />
                {planned && (
                  <Badge size="sm" variant="warning">
                    {t('Includes estimates')}
                  </Badge>
                )}
              </>
            }
          >
            <Metric
              label={t('Confirmed booking value')}
              amount={reportMoney(revenue, currency)}
              operation="plus"
            />
            <Metric
              label={t('Commission')}
              amount={amount((row) => row.commission)}
              operation="minus"
            />
            <Metric label={t('Cost')} amount={reportMoney(cost, currency)} operation="minus" />
            {plan !== cost && (
              <Metric label={t('Planned cost')} amount={reportMoney(plan, currency)} />
            )}
          </Total>
          <div className="border-t" />
          <Total name={t('Net cash received')} icon={IconCash} value={amount((row) => row.paid)}>
            <Metric
              label={t('Cash received')}
              amount={amount((row) => row.cashReceived)}
              operation="plus"
            />
            <Metric
              label={t('Cash refunds')}
              amount={amount((row) => row.cashRefunded)}
              operation="minus"
            />
            {group.every((row) => row.outstandingPayables !== null) && (
              <Metric
                label={t('Outstanding supplier payables')}
                amount={amount((row) => row.outstandingPayables ?? 0)}
              />
            )}
          </Total>
        </div>
      </section>
    );
  });
};
