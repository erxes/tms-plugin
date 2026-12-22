import { IconChartBar } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  type ReportRange,
  ReportPeriodFilter,
  useReportPeriod,
} from '~/components/ReportPeriod.tsx';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { Page, Section } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { useChannel } from '@/channels/useChannel.ts';
import { Profitability } from './Profitability.tsx';

type ChannelRow = Outputs['reports']['channelSales'][number];

const channelName = (row: ChannelRow) => row.channelName ?? label(row.channel);

const CHANNEL_COLUMNS: Column<ChannelRow>[] = [
  { header: 'Channel', cell: channelName },
  { header: 'Bookings', cell: (row) => row.bookings },
  { header: 'Cancelled', cell: (row) => row.cancelled },
  { header: 'Revenue', cell: (row) => money(row.revenue, row.currency), align: 'end' },
  { header: 'Commission', cell: (row) => money(row.commission, row.currency), align: 'end' },
];

const CHANNEL_HEADER = ['Channel', 'Currency', 'Bookings', 'Cancelled', 'Revenue', 'Commission'];

const channelExported = (row: ChannelRow) => [
  channelName(row),
  row.currency,
  row.bookings,
  row.cancelled,
  toAmountInput(row.revenue, row.currency),
  toAmountInput(row.commission, row.currency),
];

/** Profit per departure. Cost is each line's actual where recorded, its plan otherwise. */
const ReportResults = ({ range }: { range: ReportRange }) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();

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
        <DataList
          rows={channelRows}
          rowKey={(row) => `${row.channelId ?? row.channel}|${row.currency}`}
          columns={CHANNEL_COLUMNS}
          pending={channels.isPending}
          error={channels.error}
          empty={t('No bookings in this period')}
        />
      </Section>
    </>
  );
};

export const ReportsPage = () => {
  const { t } = useTranslation('tms');
  const period = useReportPeriod(-30, 60);

  return (
    <Page
      icon={IconChartBar}
      crumbs={[{ label: t('Reports') }]}
      bar={<ReportPeriodFilter id="tms-reports-period" period={period} />}
    >
      <div className="flex flex-col gap-4 p-3">
        <ReportResults range={period.range} />
      </div>
    </Page>
  );
};
