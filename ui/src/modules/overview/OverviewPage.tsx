import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCoins,
  IconLayoutDashboard,
  IconMap2,
  IconTicket,
  IconUsers,
} from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ReportPeriod, type ReportRange } from '~/components/ReportPeriod.tsx';
import { DataList } from '~/components/DataList.tsx';
import { DEPARTURE_COLUMNS } from '@/departures/columns.tsx';
import { ErrorText, Page, Section, Stat } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';

const Figures = ({ data }: { data: Outputs['reports']['overview'] }) => {
  const { t } = useTranslation('tms');
  const used = data.capacity ? Math.round((data.passengers / data.capacity) * 100) : 0;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat icon={IconMap2} label={t('Published tours')} value={data.activeTours} />
      <Stat
        icon={IconCalendarEvent}
        tone="info"
        label={t('Departures')}
        value={data.departures}
        hint={t('{{soldOut}} sold out, {{ready}} ready', {
          soldOut: data.soldOut,
          ready: data.ready,
        })}
      />
      <Stat
        icon={IconUsers}
        tone="info"
        label={t('Passengers')}
        value={data.passengers}
        hint={t('{{held}} seats held, {{used}}% of seats sold', { held: data.heldSeats, used })}
      />
      <Stat
        icon={IconAlertTriangle}
        tone={data.openIncidents || data.overdueTasks ? 'warning' : 'neutral'}
        label={t('Open incidents')}
        value={data.openIncidents}
        hint={t('{{count}} tasks overdue', { count: data.overdueTasks })}
      />
      {Object.entries(data.bookingsByStatus).map(([status, count]) => (
        <Stat
          key={status}
          icon={IconTicket}
          label={t('Bookings: {{status}}', { status: label(status) })}
          value={count}
        />
      ))}
      {data.money?.map((row) => (
        <Stat
          key={row.currency}
          icon={IconCoins}
          tone={row.margin < 0 ? 'danger' : 'success'}
          label={t('Margin ({{currency}})', { currency: row.currency })}
          value={money(row.margin, row.currency)}
          hint={t('Revenue {{revenue}}, cost {{cost}}', {
            revenue: money(row.revenue, row.currency),
            cost: money(row.cost, row.currency),
          })}
        />
      ))}
    </div>
  );
};

/** What sells, what leaves in the next weeks, how ready it is and what it earns. */
const OverviewResults = ({ range }: { range: ReportRange }) => {
  const { t } = useTranslation('tms');
  const overview = useQuery(orpc.reports.overview.queryOptions({ input: range }));

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions(pagesOf({ ...range, limit: 20 })),
  );

  return (
    <>
      <ErrorText error={overview.error} />
      {overview.data && <Figures data={overview.data} />}
      <Section title={t('Departures in this period')}>
        <DataList
          rows={rowsOf(departures.data)}
          more={departures}
          pending={departures.isPending}
          error={departures.error}
          rowKey={(row) => row.id}
          columns={DEPARTURE_COLUMNS}
          empty={t('No departures in this period')}
        />
      </Section>
    </>
  );
};

export const OverviewPage = () => {
  const { t } = useTranslation('tms');

  return (
    <Page icon={IconLayoutDashboard} crumbs={[{ label: t('Overview') }]}>
      <div className="flex flex-col gap-6 p-4">
        <ReportPeriod fromDays={0} toDays={30}>
          {(range) => <OverviewResults range={range} />}
        </ReportPeriod>
      </div>
    </Page>
  );
};
