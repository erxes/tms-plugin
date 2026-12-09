import { IconLayoutDashboard } from '@tabler/icons-react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { buttonVariants, PageSubHeader } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CursorTable } from '~/components/CursorTable.tsx';
import { type DayPeriod, DayRange } from '~/components/DayRange.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import { DEPARTURE_TABLE } from '@/departures/columns.tsx';
import { isoDay } from '~/lib/format.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { PLUGIN, orpc } from '~/orpc.ts';
import { Kpis, Tiles } from './Figures.tsx';

/** The period's departures in core's record table, loading more as it scrolls. */
const Departures = ({ range }: { range: DayPeriod }) => {
  const { t } = useTranslation('tms');

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions({
      ...pagesOf({ ...range, limit: 30 }),
      enabled: Boolean(range.from && range.to),
      placeholderData: keepPreviousData,
    }),
  );

  const rows = rowsOf(departures.data);

  return (
    <section className="flex min-h-96 flex-1 flex-col">
      <header className="flex items-center justify-between gap-2 px-3">
        <h2 className="text-sm font-semibold">{t('Departures in this period')}</h2>
        <Link to="/tms/departures" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          {t('View all')}
        </Link>
      </header>
      <ErrorText error={departures.error} />
      {!departures.isPending && !departures.error && !rows.length ? (
        <p className="m-3 rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {t('No departures in this period')}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <CursorTable
            tableId={`${PLUGIN}_overview_departures`}
            columns={DEPARTURE_TABLE}
            rows={rows}
            pending={departures.isPending}
            more={departures}
          />
        </div>
      )}
    </section>
  );
};

/** What sells, what leaves in the period, how full and ready it is and what it earns. */
export const OverviewPage = () => {
  const { t } = useTranslation('tms');
  const [range, setRange] = useState<DayPeriod>({ from: isoDay(0), to: isoDay(30) });

  const overview = useQuery(
    orpc.reports.overview.queryOptions({
      input: range,
      enabled: Boolean(range.from && range.to),
      placeholderData: keepPreviousData,
    }),
  );

  return (
    <Page
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Overview') }]}
      bar={
        <PageSubHeader className="items-center">
          <DayRange value={range} onChange={setRange} />
        </PageSubHeader>
      }
    >
      {range.from && range.to ? (
        <div className="flex h-full flex-col gap-3 pt-3">
          <div className="flex flex-col gap-3 px-3">
            <ErrorText error={overview.error} />
            <Kpis data={overview.data} />
            {overview.data && <Tiles data={overview.data} />}
          </div>
          <Departures range={range} />
        </div>
      ) : (
        <output className="m-3 text-sm text-muted-foreground">
          {t('Select a start and end date to view this period.')}
        </output>
      )}
    </Page>
  );
};
