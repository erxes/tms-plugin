import { IconLayoutDashboard, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page, Section } from '~/components/Page.tsx';
import { ShareBar } from '~/components/ShareBar.tsx';
import { percent, Row, Tile } from '~/components/Tile.tsx';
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

/** How many departures leave today, this week and this month. */
const Schedule = ({ data }: { data: Dashboard['summary'] }) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();

  const spans = [
    { key: 'today', name: t('Departures today'), value: data.today },
    { key: 'week', name: t('Next 7 days'), value: data.nextSeven },
    { key: 'month', name: t('Next 30 days'), value: data.nextThirty },
  ];

  return (
    <Tile title={t('Departures')}>
      <div className="grid grid-cols-3 gap-2">
        {spans.map((span) => (
          <div key={span.key} className="flex min-w-0 flex-col">
            <span className="text-2xl leading-tight font-semibold tabular-nums">
              {fmt.number(span.value)}
            </span>
            <span className="text-xs text-muted-foreground">{span.name}</span>
          </div>
        ))}
      </div>
    </Tile>
  );
};

const RISK_FILLS: Record<Risk, string> = {
  ready: 'bg-success',
  at_risk: 'bg-warning',
  blocked: 'bg-destructive',
};

/** Ready, at-risk and blocked departures; a row filters the list to its level. */
const Readiness = ({
  data,
  risk,
  pick,
}: {
  data: Dashboard['summary'];
  risk: Risk | undefined;
  pick: (next: Risk | undefined) => void;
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
      {RISKS.map((level) => (
        <Row
          key={level}
          fill={RISK_FILLS[level]}
          name={riskLabel(level)}
          value={fmt.number(counts[level])}
          share={percent(counts[level], total)}
          pressed={risk === level}
          onClick={() => pick(risk === level ? undefined : level)}
        />
      ))}
    </Tile>
  );
};

/** What still needs doing before the departures can leave. */
const OpenIssues = ({ data }: { data: Dashboard['summary'] }) => {
  const { t } = useTranslation('tms');
  const fmt = useFormat();

  const issues = [
    {
      key: 'tasks',
      name: t('Overdue operational tasks'),
      value: data.overdueTasks,
      alert: 'danger',
    },
    {
      key: 'suppliers',
      name: t('Outstanding supplier confirmations'),
      value: data.supplierConfirmations,
      alert: 'warning',
    },
    {
      key: 'conflicts',
      name: t('Unresolved resource conflicts'),
      value: data.resourceConflicts,
      alert: 'danger',
    },
  ] as const;

  return (
    <Tile title={t('Open issues')}>
      {issues.map((issue) => (
        <Row
          key={issue.key}
          name={issue.name}
          value={fmt.number(issue.value)}
          alert={issue.value > 0 && issue.alert}
        />
      ))}
      <FollowUpCounts counts={data.supplierFollowUps} />
    </Tile>
  );
};

const DashboardSummary = ({
  data,
  risk,
  pick,
}: {
  data: Dashboard;
  risk: Risk | undefined;
  pick: (next: Risk | undefined) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <section aria-label={t('Summary for selected departures')} className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Schedule data={data.summary} />
        <Readiness data={data.summary} risk={risk} pick={pick} />
        <OpenIssues data={data.summary} />
      </div>
      <p className="text-xs text-muted-foreground">
        {t('Dates and times in {{timezone}}. Checked {{time}}.', {
          timezone: data.timezone,
          time: scheduledTime(data.checkedLocal),
        })}{' '}
        {t('Ready means no current blockers or warnings. Sign-off is shown separately.')}
      </p>
    </section>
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

  return (
    <>
      {(page > 1 || nextCursor) && (
        <nav aria-label={t('Departure pages')} className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page < 2 || busy}
            onClick={() => previous()}
          >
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
      )}
    </>
  );
};

export const OperationsDashboard = () => {
  const { t } = useTranslation('tms');
  const { filters, setFilters } = useDashboardFilters();
  const [trail, setTrail] = useState<string[]>([]);

  const query = useQuery(
    orpc.operations.dashboard.queryOptions({ input: { ...filters, cursor: trail.at(-1) } }),
  );

  const data = query.data;

  const change = (next: typeof filters) => {
    void setFilters(next);
    setTrail([]);
  };

  return (
    <Page
      icon={IconLayoutDashboard}
      crumbs={[{ label: t('Departure operations') }]}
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
      <div className="grid min-w-0 gap-4 p-3">
        <h1 className="sr-only">{t('Departure operations')}</h1>
        <output className="sr-only">{query.isFetching && t('Checking departure readiness')}</output>
        <DashboardFilters active={filters} dates={data} change={change} />
        <ErrorText error={query.error} />
        {data && (
          <>
            <AssignedFollowUps items={data.assignedSupplierFollowUps} />
            <DashboardSummary
              data={data}
              risk={filters.risk}
              pick={(risk) => change({ ...filters, risk })}
            />
            <Section title={t('Matching departures: {{count}}', { count: data.summary.total })}>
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
                busy={query.isFetching}
                previous={() => setTrail(trail.slice(0, -1))}
                next={(cursor) => setTrail([...trail, cursor])}
              />
            </Section>
          </>
        )}
      </div>
    </Page>
  );
};
