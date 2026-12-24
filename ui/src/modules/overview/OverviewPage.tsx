import { IconArrowRight, IconLayoutDashboard } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { buttonVariants } from 'erxes-ui';
import { useChannel, useChannelLink } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CursorTable } from '~/components/CursorTable.tsx';
import { QueryError } from '~/components/QueryError.tsx';
import { Page } from '~/components/Page.tsx';
import {
  type ReportRange,
  ReportPeriodFilter,
  useReportPeriod,
} from '~/components/ReportPeriod.tsx';
import { DEPARTURE_GLANCE } from '@/departures/columns.tsx';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { PLUGIN, orpc } from '~/orpc.ts';
import { Attention } from './Attention.tsx';
import { OverviewKpis, PeriodSummary } from './Figures.tsx';

const PRESETS = [7, 30, 90];

// A row of core's record table, and its card's title, column heads and frame around the rows.
const ROW_HEIGHT = 33;
const TABLE_CHROME = 118;

/** The period's departures in core's record table, loading more as it scrolls. */
const Departures = ({ range }: { range: ReportRange }) => {
  const { t } = useTranslation('tms');

  const [channel] = useChannel();
  const link = useChannelLink();

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions({
      ...pagesOf({ ...range, channelId: channel ?? undefined, limit: 30 }),
    }),
  );

  const rows = rowsOf(departures.data);
  // Core's table fills its box: the box holds up to a dozen rows and grows into the space left
  // below it on the page; more rows scroll.
  const empty = !departures.isPending && !departures.error && !rows.length;
  const shown = departures.isPending ? 8 : Math.min(rows.length, 12);

  const cssVariables: Record<`--${string}`, string> =
    empty || departures.isLoadingError
      ? {}
      : { '--table-height': `${shown * ROW_HEIGHT + TABLE_CHROME}px` };

  return (
    <section
      className="flex shrink-0 grow basis-(--table-height) flex-col overflow-hidden rounded-lg border bg-background"
      style={cssVariables}
    >
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
        <h2 className="text-sm font-semibold">{t('Departures in this period')}</h2>
        <Link
          to={link('/tms/departures')}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          {t('View all')}
          <IconArrowRight />
        </Link>
      </header>
      <QueryError query={departures} />
      {empty ? (
        <p className="m-3 flex flex-1 items-center justify-center rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('No departures in this period')}
        </p>
      ) : (
        !departures.isLoadingError && (
          <div className="flex min-h-0 flex-1 flex-col">
            <CursorTable
              tableId={`${PLUGIN}_overview_departures`}
              columns={DEPARTURE_GLANCE}
              rows={rows}
              pending={departures.isPending}
              more={departures}
            />
          </div>
        )
      )}
    </section>
  );
};

/** What sells, what leaves in the period, how full and ready it is and what it earns. */
export const OverviewPage = () => {
  const { t } = useTranslation('tms');
  const period = useReportPeriod(0, 30);
  const [channel] = useChannel();

  const overview = useQuery(
    orpc.reports.overview.queryOptions({
      input: { ...period.range, channelId: channel ?? undefined },
    }),
  );

  return (
    <Page
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Overview') }]}
      bar={<ReportPeriodFilter id={`${PLUGIN}_overview`} period={period} presets={PRESETS} />}
    >
      <div className="flex min-h-full flex-col gap-3 p-3">
        <QueryError query={overview} />
        {(overview.isPending || overview.data) && <OverviewKpis data={overview.data} />}
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          <Attention />
          {overview.data && <PeriodSummary data={overview.data} range={period.range} />}
        </div>
        <Departures range={period.range} />
      </div>
    </Page>
  );
};
