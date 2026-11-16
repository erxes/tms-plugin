import { IconChartBar } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { ExportCsv } from '../components/ExportCsv.tsx';
import { ErrorText, Field, Page, Section } from '../components/Page.tsx';
import type { Outputs } from '../lib/api.ts';
import { isoDay, label, money, toMajor } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { Profitability } from './Profitability.tsx';

type ChannelRow = Outputs['reports']['channelSales'][number];

const channelName = (row: ChannelRow) => row.channelName ?? label(row.channel);

const CHANNEL_COLUMNS: Column<ChannelRow>[] = [
  { header: 'Channel', cell: channelName },
  { header: 'Bookings', cell: (row) => row.bookings },
  { header: 'Cancelled', cell: (row) => row.cancelled },
  { header: 'Revenue', cell: (row) => money(row.revenue, row.currency) },
  { header: 'Commission', cell: (row) => money(row.commission, row.currency) },
];

const CHANNEL_HEADER = ['Channel', 'Currency', 'Bookings', 'Cancelled', 'Revenue', 'Commission'];

const channelExported = (row: ChannelRow) => [
  channelName(row),
  row.currency,
  row.bookings,
  row.cancelled,
  toMajor(row.revenue, row.currency),
  toMajor(row.commission, row.currency),
];

/** Profit per departure. Cost is each line's actual where recorded, its plan otherwise. */
export const ReportsPage = () => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState({ from: isoDay(-30), to: isoDay(60) });
  const settled = { enabled: Boolean(range.from && range.to), placeholderData: keepPreviousData };
  const report = useQuery(orpc.reports.profitability.queryOptions({ input: range, ...settled }));
  const channels = useQuery(orpc.reports.channelSales.queryOptions({ input: range, ...settled }));
  const name = `${range.from}-${range.to}`;
  const channelRows = channels.data ?? [];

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
        <Profitability
          rows={report.data ?? []}
          pending={report.isPending}
          error={report.error}
          name={name}
        />
        <Section
          title={t('Sales by channel')}
          actions={
            <ExportCsv
              name={`sales-${name}`}
              header={CHANNEL_HEADER}
              rows={channelRows.map(channelExported)}
            />
          }
        >
          <ErrorText error={channels.error} />
          <DataList
            rows={channelRows}
            rowKey={(row) => `${row.channelId ?? row.channel}|${row.currency}`}
            columns={CHANNEL_COLUMNS}
            empty={channels.isPending ? t('Loading…') : t('No bookings in this period')}
          />
        </Section>
      </div>
    </Page>
  );
};
