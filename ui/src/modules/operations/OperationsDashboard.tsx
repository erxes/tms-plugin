import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarWeek,
  IconClockExclamation,
  IconLayoutDashboard,
  IconInfoCircle,
  IconRefresh,
  IconStack2,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  cn,
  oneOf,
  Popover,
  Skeleton,
  ToggleGroup,
  useFormat,
  useMediaQuery,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '~/components/Page.tsx';
import { QueryError } from '~/components/QueryError.tsx';
import { Kpi, KpiStrip } from '~/components/Tile.tsx';
import type { Outputs } from '~/lib/api.ts';
import { scheduledTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { DashboardDeparture } from './DashboardDeparture.tsx';
import {
  DashboardFilters,
  type Risk,
  RISKS,
  useDashboardFilters,
  useRiskLabel,
} from './DashboardFilters.tsx';
import { AssignedFollowUps, FollowUpCounts } from './FollowUpCounts.tsx';

type Dashboard = Outputs['operations']['dashboard'];

type Summary = Dashboard['summary'];

/** What leaves soon and what still stops it leaving, in one strip. */
const Figures = ({ data }: { data: Summary }) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();

  return (
    <KpiStrip columns={6} label={t('Summary for selected departures')}>
      <Kpi icon={IconCalendarEvent} name={t('Departures today')} value={fmt.number(data.today)} />
      <Kpi icon={IconCalendarWeek} name={t('Next 7 days')} value={fmt.number(data.nextSeven)} />
      <Kpi icon={IconCalendarWeek} name={t('Next 30 days')} value={fmt.number(data.nextThirty)} />
      <Kpi
        icon={IconClockExclamation}
        name={t('Tasks overdue')}
        value={fmt.number(data.overdueTasks)}
        alert={data.overdueTasks > 0 && 'danger'}
      />
      <Kpi
        icon={IconBuildingStore}
        name={t('Suppliers to confirm')}
        value={fmt.number(data.supplierConfirmations)}
        alert={data.supplierConfirmations > 0 && 'warning'}
      />
      <Kpi
        icon={IconStack2}
        name={t('Resource conflicts')}
        value={fmt.number(data.resourceConflicts)}
        alert={data.resourceConflicts > 0 && 'danger'}
      />
    </KpiStrip>
  );
};

const RISK_FILLS: Record<Risk, string> = {
  ready: 'bg-success',
  at_risk: 'bg-warning',
  blocked: 'bg-destructive',
};

const Readiness = ({
  data,
  risk,
  pick,
}: {
  data: Dashboard;
  risk: Risk | undefined;
  pick: (next: Risk | null) => void;
}) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();
  const riskLabel = useRiskLabel();
  const compact = useMediaQuery('(max-width: 639px)');
  const total = RISKS.reduce((sum, level) => sum + data.riskCounts[level], 0);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <ToggleGroup
        variant="outline"
        size="sm"
        aria-label={t('Operational risk')}
        className={compact ? 'grid w-full grid-cols-2' : 'flex-wrap'}
        value={[risk ?? 'all']}
        onValueChange={([next]) => pick(oneOf(RISKS, next ?? null) ?? null)}
      >
        <ToggleGroup.Item value="all">
          {t('All readiness levels', 'All')}{' '}
          <span className="tabular-nums">{fmt.number(total)}</span>
        </ToggleGroup.Item>
        {RISKS.map((level) => (
          <ToggleGroup.Item key={level} value={level}>
            <span className={cn('size-2 rounded-full', RISK_FILLS[level])} />
            {riskLabel(level)}
            <span className="tabular-nums">{fmt.number(data.riskCounts[level])}</span>
          </ToggleGroup.Item>
        ))}
      </ToggleGroup>
      <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <span className="wrap-anywhere">
          {t('Checked {{time}}', { time: scheduledTime(data.checkedLocal) })} · {data.timezone}
        </span>
        <Popover>
          <Popover.Trigger
            render={
              <Button
                size="icon"
                variant="ghost"
                aria-label={t('How it works')}
                className="size-6 shrink-0"
              />
            }
          >
            <IconInfoCircle />
          </Popover.Trigger>
          <Popover.Content align="end" className="w-72">
            {t('Ready means no current blockers or warnings. Sign-off is shown separately.')}
          </Popover.Content>
        </Popover>
      </div>
    </div>
  );
};

const Pager = ({
  page,
  nextCursor,
  busy,
  previous,
  next,
}: {
  page: number;
  nextCursor: string | null;
  busy: boolean;
  previous: () => void;
  next: (cursor: string) => void;
}) => {
  const { t } = useTranslation('tms');

  if (page < 2 && !nextCursor) return null;

  return (
    <nav aria-label={t('Departure pages')} className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" disabled={page < 2 || busy} onClick={previous}>
        {t('Previous')}
      </Button>
      <span className="text-sm">{t('Page {{page}}', { page })}</span>
      <Button
        type="button"
        variant="outline"
        disabled={!nextCursor || busy}
        onClick={() => {
          if (nextCursor) next(nextCursor);
        }}
      >
        {t('Next')}
      </Button>
    </nav>
  );
};

const Departures = ({
  data,
  busy,
  trail,
  setTrail,
}: {
  data: Dashboard;
  busy: boolean;
  trail: string[];
  setTrail: (next: string[]) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="sr-only">
        {t('Matching departures: {{count}}', { count: data.summary.total })}
      </h2>
      {data.items.length ? (
        data.items.map((departure) => (
          <DashboardDeparture key={departure.id} departure={departure} />
        ))
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('No departures match these filters.')}
        </p>
      )}
      <Pager
        page={trail.length + 1}
        nextCursor={data.nextCursor}
        busy={busy}
        previous={() => setTrail(trail.slice(0, -1))}
        next={(cursor) => setTrail([...trail, cursor])}
      />
    </section>
  );
};

export const OperationsDashboard = () => {
  const { t } = useTranslation('tms');
  const { period, filters, setRisk } = useDashboardFilters();
  // The pages walked so far belong to the filters they were walked under.
  const filterKey = JSON.stringify(filters);
  const [paging, setPaging] = useState({ filterKey, trail: [] as string[] });
  const trail = paging.filterKey === filterKey ? paging.trail : [];
  const setTrail = (next: string[]) => setPaging({ filterKey, trail: next });

  const query = useQuery(
    orpc.operations.dashboard.queryOptions({ input: { ...filters, cursor: trail.at(-1) } }),
  );

  const data = query.data;

  return (
    <Page
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Departure operations') }]}
      bar={<DashboardFilters period={period} />}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => {
            if (trail.length) setTrail([]);
            else void query.refetch();
          }}
        >
          <IconRefresh className={cn(query.isFetching && 'animate-spin')} />
          {t('Refresh')}
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-3 p-3">
        <h1 className="sr-only">{t('Departure operations')}</h1>
        <output className="sr-only">{query.isFetching && t('Checking departure readiness')}</output>
        <QueryError query={query} />
        {query.isPending && <Skeleton className="h-16 w-full" />}
        {data && (
          <>
            <Figures data={data.summary} />
            <FollowUpCounts counts={data.summary.supplierFollowUps} />
            <AssignedFollowUps items={data.assignedSupplierFollowUps} />
            <Readiness data={data} risk={filters.risk} pick={setRisk} />
            <Departures data={data} busy={query.isFetching} trail={trail} setTrail={setTrail} />
          </>
        )}
      </div>
    </Page>
  );
};
