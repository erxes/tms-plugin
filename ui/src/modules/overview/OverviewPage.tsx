import { IconArrowRight, IconLayoutDashboard } from '@tabler/icons-react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CursorTable } from '~/components/CursorTable.tsx';
import { ErrorText, Page } from '~/components/Page.tsx';
import {
  type ReportRange,
  ReportPeriodFilter,
  useReportPeriod,
} from '~/components/ReportPeriod.tsx';
import { DEPARTURE_GLANCE } from '@/departures/columns.tsx';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { PLUGIN, orpc } from '~/orpc.ts';
import { Attention } from './Attention.tsx';
import { Kpis, Tiles } from './Figures.tsx';

const PRESETS = [7, 30, 90];

/** The period's departures in core's record table, loading more as it scrolls. */
const Departures = ({ range }: { range: ReportRange }) => {
  const { t } = useTranslation('tms');

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions({
      ...pagesOf({ ...range, limit: 30 }),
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
          <IconArrowRight />
        </Link>
      </header>
      <ErrorText error={departures.error} />
      {!departures.isPending && !departures.error && !rows.length ? (
        <p className="m-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('No departures in this period')}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <CursorTable
            tableId={`${PLUGIN}_overview_departures`}
            columns={DEPARTURE_GLANCE}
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
  const period = useReportPeriod(0, 30);

  const overview = useQuery(
    orpc.reports.overview.queryOptions({
      input: period.range,
      placeholderData: keepPreviousData,
    }),
  );

  return (
    <Page
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Overview') }]}
      bar={<ReportPeriodFilter id={`${PLUGIN}_overview`} period={period} presets={PRESETS} />}
    >
      <div className="flex h-full flex-col gap-4 pt-3">
        <div className="flex flex-col gap-3 px-3">
          <ErrorText error={overview.error} />
          <Kpis data={overview.data} />
          <Attention />
          {overview.data && <Tiles data={overview.data} />}
        </div>
        <Departures range={period.range} />
      </div>
    </Page>
  );
};
