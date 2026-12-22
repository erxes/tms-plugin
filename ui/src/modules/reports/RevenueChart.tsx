import { cn, ScrollArea, ToggleGroup } from 'erxes-ui';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { ShareBar } from '~/components/ShareBar.tsx';
import { day, reportMoney } from '~/lib/format.ts';
import type { Row } from './columns.tsx';

const groupings = ['tour', 'date'] as const;
const grouping = parseAsStringLiteral(groupings).withDefault('tour');

const series = (rows: Row[], by: (typeof groupings)[number]) => {
  const groups = Map.groupBy(rows, (row) => (by === 'tour' ? row.tourId : row.startDate));

  const points = [...groups].map(([key, group]) => ({
    key,
    name: by === 'tour' ? group[0]?.tourName : day(key),
    revenue: group.reduce((sum, row) => sum + row.revenue, 0),
    expenses: group.reduce((sum, row) => sum + row.cost + row.commission, 0),
  }));

  return points.toSorted((a, b) =>
    by === 'tour' ? b.revenue - a.revenue : a.key.localeCompare(b.key),
  );
};

const Bar = ({
  label,
  value,
  currency,
  total,
  fill,
}: {
  label: string;
  value: number;
  currency: string;
  total: number;
  fill: string;
}) => (
  <div className="flex items-center gap-2">
    <span className="sr-only">{label}</span>
    <ShareBar total={total} parts={[{ key: label, value, fill }]} />
    <span className="w-36 shrink-0 break-words text-right tabular-nums">
      {reportMoney(value, currency)}
    </span>
  </div>
);

export const RevenueChart = ({ rows, currency }: { rows: Row[]; currency: string }) => {
  const { t } = useTranslation('tms');
  const [by, setBy] = useQueryState('group', grouping);
  const points = series(rows, by);
  const total = points.reduce((max, point) => Math.max(max, point.revenue, point.expenses), 0);
  const revenue = t('Revenue');
  const expenses = t('Cost and commission');

  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background p-3 text-xs">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{t('Revenue and expenses')}</span>
        <ToggleGroup
          size="sm"
          variant="outline"
          aria-label={t('Group by')}
          value={[by]}
          onValueChange={([next]) => {
            if (next === 'tour' || next === 'date') void setBy(next);
          }}
        >
          <ToggleGroup.Item value="tour">{t('By tour')}</ToggleGroup.Item>
          <ToggleGroup.Item value="date">{t('By date')}</ToggleGroup.Item>
        </ToggleGroup>
      </figcaption>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-primary" />
          {revenue}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-warning" />
          {expenses}
        </span>
      </div>
      <ScrollArea key={by} fitWidth className="max-h-48">
        <ol className="flex flex-col gap-3">
          {points.map((point) => {
            const margin = point.revenue - point.expenses;

            return (
              <li key={point.key} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <span className="min-w-0 truncate font-medium" title={point.name}>
                    {point.name}
                  </span>
                  <span
                    className={cn(
                      'tabular-nums',
                      margin < 0 ? 'text-destructive-text' : 'text-muted-foreground',
                    )}
                  >
                    {margin < 0 ? t('Forecast loss') : t('Forecast margin')}{' '}
                    {reportMoney(margin, currency)}
                  </span>
                </div>
                <Bar
                  total={total}
                  label={revenue}
                  value={point.revenue}
                  currency={currency}
                  fill="bg-primary"
                />
                <Bar
                  total={total}
                  label={expenses}
                  value={point.expenses}
                  currency={currency}
                  fill="bg-warning"
                />
              </li>
            );
          })}
        </ol>
      </ScrollArea>
    </figure>
  );
};
