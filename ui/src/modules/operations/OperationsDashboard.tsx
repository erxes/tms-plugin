import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCalendarWeek,
  IconClockExclamation,
  IconLayoutDashboard,
  IconRefresh,
  IconStack2,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, oneOf, RecordList, ToggleGroup, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page, Section } from '~/components/Page.tsx';
import { useRowChecks } from '~/components/RowChecks.tsx';
import { ShareBar } from '~/components/ShareBar.tsx';
import { Kpi, KpiStrip, percent, Tile } from '~/components/Tile.tsx';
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

/** Ready, at-risk and blocked departures, and supplier follow-ups; a level filters the list. */
const Readiness = ({
  data,
  risk,
  pick,
}: {
  data: Summary;
  risk: Risk | undefined;
  pick: (next: Risk | null) => void;
}) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();
  const riskLabel = useRiskLabel();

  const counts: Record<Risk, number> = {
    ready: data.ready,
    at_risk: data.atRisk,
    blocked: data.blocked,
  };

  const total = RISKS.reduce((sum, level) => sum + counts[level], 0);

  return (
    <Tile
      title={t('Readiness')}
      aside={t('{{ready}} of {{total}} ready', { ready: data.ready, total })}
    >
      <ShareBar
        total={total}
        parts={RISKS.map((level) => ({
          key: level,
          value: counts[level],
          fill: RISK_FILLS[level],
        }))}
      />
      <ToggleGroup
        variant="outline"
        size="sm"
        aria-label={t('Operational risk')}
        className="flex-wrap self-start"
        value={risk ? [risk] : []}
        onValueChange={([next]) => pick(oneOf(RISKS, next ?? null) ?? null)}
      >
        {RISKS.map((level) => (
          <ToggleGroup.Item key={level} value={level}>
            <span className={cn('size-2 rounded-full', RISK_FILLS[level])} />
            {riskLabel(level)}
            <span className="tabular-nums">{fmt.number(counts[level])}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {percent(counts[level], total)}%
            </span>
          </ToggleGroup.Item>
        ))}
      </ToggleGroup>
      <p className="text-xs text-muted-foreground">
        {t('Ready means no current blockers or warnings. Sign-off is shown separately.')}
      </p>
      <FollowUpCounts counts={data.supplierFollowUps} />
    </Tile>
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
  const checks = useRowChecks(data.items.map((item) => item.id));

  return (
    <Section
      title={t('Matching departures: {{count}}', { count: data.summary.total })}
      actions={
        <span className="text-xs text-muted-foreground">
          {t('Dates and times in {{timezone}}. Checked {{time}}.', {
            timezone: data.timezone,
            time: scheduledTime(data.checkedLocal),
          })}
        </span>
      }
    >
      {data.items.length ? (
        <>
          {checks.labelled}
          {data.items.map((departure) => (
            <DashboardDeparture
              key={departure.id}
              departure={departure}
              selected={checks.has(departure.id)}
            >
              {checks.row(departure.id, departure.code)}
            </DashboardDeparture>
          ))}
        </>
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
    </Section>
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
        <ErrorText error={query.error} />
        {data && (
          <>
            <Figures data={data.summary} />
            <div
              className={cn(
                'grid grid-cols-1 items-start gap-3',
                data.assignedSupplierFollowUps.length > 0 && 'lg:grid-cols-2',
              )}
            >
              <Readiness data={data.summary} risk={filters.risk} pick={(risk) => setRisk(risk)} />
              <AssignedFollowUps items={data.assignedSupplierFollowUps} />
            </div>
            <RecordList.Provider listId={JSON.stringify([filterKey, trail.at(-1)])}>
              <Departures data={data} busy={query.isFetching} trail={trail} setTrail={setTrail} />
            </RecordList.Provider>
          </>
        )}
      </div>
    </Page>
  );
};
