import { IconLayoutDashboard } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataList } from '../components/DataList.tsx';
import { DEPARTURE_COLUMNS } from '../departures/columns.tsx';
import { ErrorText, Field, Page, Section, Stat } from '../components/Page.tsx';
import type { Outputs } from '../lib/api.ts';
import { isoDay, label, money } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

const Figures = ({ data }: { data: Outputs['reports']['overview'] }) => {
  const { t } = useTranslation('tms');
  const used = data.capacity ? Math.round((data.passengers / data.capacity) * 100) : 0;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label={t('Published tours')} value={data.activeTours} />
      <Stat
        label={t('Departures')}
        value={data.departures}
        hint={t('{{soldOut}} sold out, {{ready}} ready', {
          soldOut: data.soldOut,
          ready: data.ready,
        })}
      />
      <Stat
        label={t('Passengers')}
        value={data.passengers}
        hint={t('{{held}} seats held, {{used}}% of seats sold', { held: data.heldSeats, used })}
      />
      <Stat
        label={t('Open incidents')}
        value={data.openIncidents}
        hint={t('{{count}} tasks overdue', { count: data.overdueTasks })}
      />
      {Object.entries(data.bookingsByStatus).map(([status, count]) => (
        <Stat
          key={status}
          label={t('Bookings: {{status}}', { status: label(status) })}
          value={count}
        />
      ))}
      {data.money?.map((row) => (
        <Stat
          key={row.currency}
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
export const OverviewPage = () => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState({ from: isoDay(0), to: isoDay(30) });
  const settled = { enabled: Boolean(range.from && range.to), placeholderData: keepPreviousData };
  const overview = useQuery(orpc.reports.overview.queryOptions({ input: range, ...settled }));

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { ...range, limit: 20 }, ...settled }),
  );

  return (
    <Page icon={IconLayoutDashboard} crumbs={[{ label: t('Overview') }]}>
      <div className="flex flex-col gap-6 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('From')} htmlFor="overview-from">
            <Input
              id="overview-from"
              type="date"
              value={range.from}
              onChange={(event) => setRange({ ...range, from: event.target.value })}
            />
          </Field>
          <Field label={t('To')} htmlFor="overview-to">
            <Input
              id="overview-to"
              type="date"
              value={range.to}
              onChange={(event) => setRange({ ...range, to: event.target.value })}
            />
          </Field>
        </div>
        <ErrorText error={overview.error} />
        {overview.data && <Figures data={overview.data} />}
        <Section title={t('Departures in this period')}>
          <DataList
            rows={departures.data?.items ?? []}
            rowKey={(row) => row.id}
            columns={DEPARTURE_COLUMNS}
            empty={t('No departures in this period')}
          />
        </Section>
      </div>
    </Page>
  );
};
