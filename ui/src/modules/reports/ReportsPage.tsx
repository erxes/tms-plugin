import { IconChartBar } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Command, Filter, toAmountInput, toIsoDay } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { ReportPeriodFilter, useReportPeriod } from '~/components/ReportPeriod.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ShareBar } from '~/components/ShareBar.tsx';
import { percent } from '~/components/Tile.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { Page, Section } from '~/components/Page.tsx';
import { TourChip, TourFilterItem, TourOptions } from '~/components/TourFilter.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { label as channelLabel, reportMoney } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { Profitability } from './Profitability.tsx';

type ChannelRow = Outputs['reports']['channelSales'][number];

const channelName = (row: ChannelRow) => row.channelName ?? channelLabel(row.channel);

const CHANNEL_COLUMNS: Column<ChannelRow>[] = [
  {
    header: 'Channel',
    cell: (row) => (
      <span className="min-w-0 max-w-64 truncate" title={channelName(row)}>
        {channelName(row)}
      </span>
    ),
  },
  { header: 'Confirmed bookings', cell: (row) => row.bookings, align: 'end' },
  { header: 'Cancelled', cell: (row) => row.cancelled, align: 'end' },
  { header: 'Revenue', cell: (row) => reportMoney(row.revenue, row.currency), align: 'end' },
  { header: 'Commission', cell: (row) => reportMoney(row.commission, row.currency), align: 'end' },
  {
    header: 'After commission',
    cell: (row) => (
      <span className="font-medium">{reportMoney(row.revenue - row.commission, row.currency)}</span>
    ),
    align: 'end',
  },
];

const salesColumns = (rows: ChannelRow[], scoped: boolean): Column<ChannelRow>[] => {
  if (scoped) return CHANNEL_COLUMNS;
  const totals = new Map<string, number>();

  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.revenue);

  return [
    ...CHANNEL_COLUMNS,
    {
      header: 'Sales share',
      align: 'end',
      cell: (row) => {
        const total = totals.get(row.currency) ?? 0;

        return total ? (
          <span className="flex items-center gap-2">
            <ShareBar
              className="h-1.5 w-16"
              total={total}
              parts={[{ key: 'sales', value: row.revenue, fill: 'bg-primary' }]}
            />
            <span className="w-10 text-right">{percent(row.revenue, total)}%</span>
          </span>
        ) : (
          '—'
        );
      },
    },
  ];
};

const CHANNEL_HEADER = ['Channel', 'Currency', 'Bookings', 'Cancelled', 'Revenue', 'Commission'];

const channelExported = (row: ChannelRow) => [
  channelName(row),
  row.currency,
  row.bookings,
  row.cancelled,
  toAmountInput(row.revenue, row.currency),
  toAmountInput(row.commission, row.currency),
];

const ChannelBreakdown = ({ rows }: { rows: ChannelRow[] }) => {
  const { t } = useTranslation('tms');

  return [...Map.groupBy(rows, (row) => row.currency)].map(([currency, group]) => {
    const revenue = group.reduce((total, row) => total + row.revenue, 0);
    const commission = group.reduce((total, row) => total + row.commission, 0);

    if (!revenue) return null;
    const net = revenue - commission;

    return (
      <figure
        key={currency}
        className="flex flex-col gap-2 rounded-lg border p-3 text-xs tabular-nums"
      >
        <figcaption className="flex flex-wrap items-center justify-between gap-1 font-medium">
          <span>{t('After commission')}</span>
          <span className="text-lg">{reportMoney(net, currency)}</span>
        </figcaption>
        <ShareBar
          total={revenue}
          parts={[
            { key: 'net', value: net, fill: 'bg-primary' },
            { key: 'commission', value: commission, fill: 'bg-warning' },
          ]}
        />
        <div className="flex flex-wrap justify-between gap-2 text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-primary" />
            {t('After commission')} {percent(net, revenue)}%
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warning" />
            {t('Commission')} {percent(commission, revenue)}% · {reportMoney(commission, currency)}
          </span>
        </div>
      </figure>
    );
  });
};

/** Profit per departure. Cost is each line's actual where recorded, its plan otherwise. */
const ReportResults = ({ range }: { range: Inputs['reports']['profitability'] }) => {
  const { t } = useTranslation('tms');
  const [channel, setChannel] = useChannel();

  // Costs belong to the departure as a whole. A single channel only has sales and commission.
  const report = useQuery({
    ...orpc.reports.profitability.queryOptions({ input: range }),
    enabled: !channel,
  });

  const channels = useQuery(
    orpc.reports.channelSales.queryOptions({
      input: { ...range, channelId: channel ?? undefined },
    }),
  );

  const name = `${range.from}-${range.to}`;
  const channelRows = channels.data ?? [];

  return (
    <>
      {!channel && (
        <Profitability
          rows={report.data ?? []}
          pending={report.isPending}
          error={report.error}
          name={name}
        />
      )}
      <div className={channel ? undefined : 'border-t pt-3'}>
        <Section
          compact
          title={t('Sales by channel')}
          actions={
            <ExportCsv
              name={`sales-${name}`}
              header={CHANNEL_HEADER}
              rows={channelRows.map(channelExported)}
            />
          }
        >
          {channel && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs">
              <span>
                {t('Costs apply to the whole departure. Select all channels to see profit.')}
              </span>
              <Button size="sm" variant="outline" onClick={() => void setChannel(null)}>
                {t('Show all channels')}
              </Button>
            </div>
          )}
          {channel && <ChannelBreakdown rows={channelRows} />}
          <DataList
            compact
            rows={channelRows}
            rowKey={(row) => `${row.channelId ?? ''}|${row.channel}|${row.currency}`}
            columns={salesColumns(channelRows, !!channel)}
            pending={channels.isPending}
            error={channels.error}
            empty={t('No bookings in this period')}
          />
        </Section>
      </div>
    </>
  );
};

const monthRange = (offset: number) => {
  const today = new Date();
  const month = today.getMonth() + offset;

  return {
    from: toIsoDay(new Date(today.getFullYear(), month, 1)),
    to: toIsoDay(new Date(today.getFullYear(), month + 1, 0)),
  };
};

export const ReportsPage = () => {
  const { t } = useTranslation('tms');
  const period = useReportPeriod(-30, 60);
  const { can } = useAccess();
  const [selected] = useQueryState('tourId');
  const canViewTours = can('tms.tour.view');
  const tourId = canViewTours && selected ? selected : undefined;

  const months = [
    { label: t('Last month'), range: monthRange(-1) },
    { label: t('This month'), range: monthRange(0) },
  ];

  return (
    <Page
      icon={IconChartBar}
      crumbs={[{ label: t('Reports') }]}
      bar={
        <ReportPeriodFilter
          id="tms-reports-period"
          period={period}
          filtered={period.custom || Boolean(tourId)}
          chips={tourId && <TourChip id={tourId} />}
          items={
            <>
              {canViewTours && <TourFilterItem />}
              <Command.Group heading={t('By departure start date')}>
                {months.map(({ label, range }) => (
                  <Filter.CommandItem
                    key={range.from}
                    checked={range.from === period.range.from && range.to === period.range.to}
                    value={label}
                    onSelect={() => period.select(range)}
                  >
                    {label}
                  </Filter.CommandItem>
                ))}
              </Command.Group>
            </>
          }
          views={
            canViewTours && (
              <Filter.View filterKey="tourId">
                <TourOptions />
              </Filter.View>
            )
          }
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-4 p-3">
        <ReportResults range={{ ...period.range, tourId }} />
      </div>
    </Page>
  );
};
