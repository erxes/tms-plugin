import { IconChartBar } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordLink } from '../components/Panel.tsx';
import { DEPARTURE } from '../lib/records.ts';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Field, Page, Section, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { Outputs } from '../lib/api.ts';
import { day, isoDay, label, money } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

type Row = Outputs['reports']['profitability'][number];

type ChannelRow = Outputs['reports']['channelSales'][number];

const CHANNEL_COLUMNS: Column<ChannelRow>[] = [
  { header: 'Channel', cell: (row) => row.channelName ?? label(row.channel) },
  { header: 'Bookings', cell: (row) => row.bookings },
  { header: 'Cancelled', cell: (row) => row.cancelled },
  { header: 'Revenue', cell: (row) => money(row.revenue, row.currency) },
  { header: 'Commission', cell: (row) => money(row.commission, row.currency) },
];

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
  { header: 'Passengers', cell: (row) => `${row.passengers} / ${row.capacity}` },
  { header: 'Revenue', cell: (row) => money(row.revenue, row.currency) },
  { header: 'Commission', cell: (row) => money(row.commission, row.currency) },
  { header: 'Paid', cell: (row) => money(row.paid, row.currency) },
  { header: 'Planned cost', cell: (row) => money(row.plannedCost, row.currency) },
  {
    header: 'Actual cost',
    cell: (row) => (row.actualCost === null ? '' : money(row.actualCost, row.currency)),
  },
  { header: 'Margin', cell: (row) => money(row.margin, row.currency) },
];

/** Margin per currency: revenue less commission and cost. */
const Totals = ({ rows }: { rows: Row[] }) => {
  const { t } = useTranslation('tms');
  const byCurrency = Map.groupBy(rows, (row) => row.currency);

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {[...byCurrency].map(([currency, group]) => {
        const sum = (pick: (row: Row) => number) =>
          money(
            group.reduce((total, row) => total + pick(row), 0),
            currency,
          );

        return (
          <Stat
            key={currency}
            label={t('Margin ({{currency}})', { currency })}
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

/** Profit per departure. Cost is each line's actual where recorded, its plan otherwise. */
export const ReportsPage = () => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState({ from: isoDay(-30), to: isoDay(60) });
  const settled = { enabled: Boolean(range.from && range.to), placeholderData: keepPreviousData };
  const report = useQuery(orpc.reports.profitability.queryOptions({ input: range, ...settled }));
  const rows = report.data ?? [];
  const channels = useQuery(orpc.reports.channelSales.queryOptions({ input: range, ...settled }));

  return (
    <Page icon={IconChartBar} crumbs={[{ label: t('Reports') }]}>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('From')} htmlFor="report-from">
            <Input
              id="report-from"
              type="date"
              value={range.from}
              onChange={(event) => setRange({ ...range, from: event.target.value })}
            />
          </Field>
          <Field label={t('To')} htmlFor="report-to">
            <Input
              id="report-to"
              type="date"
              value={range.to}
              onChange={(event) => setRange({ ...range, to: event.target.value })}
            />
          </Field>
        </div>
        <ErrorText error={report.error} />
        <Totals rows={rows} />
        <DataList
          rows={rows}
          rowKey={(row) => row.departureId}
          columns={COLUMNS}
          empty={report.isPending ? t('Loading…') : t('No departures in this period')}
        />
        <Section title={t('Sales by channel')}>
          <ErrorText error={channels.error} />
          <DataList
            rows={channels.data ?? []}
            rowKey={(row) => `${row.channelId ?? row.channel}|${row.currency}`}
            columns={CHANNEL_COLUMNS}
            empty={channels.isPending ? t('Loading…') : t('No bookings in this period')}
          />
        </Section>
      </div>
    </Page>
  );
};
