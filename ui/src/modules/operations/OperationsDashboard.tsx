import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCalendarMonth,
  IconCalendarWeek,
  IconCircleCheck,
  IconCircleX,
  IconClockExclamation,
  IconLayoutDashboard,
  IconRefresh,
  IconTruck,
  IconBuildingStore,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page, Section, Stat } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { scheduledTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { DashboardDeparture } from './DashboardDeparture.tsx';
import { DashboardFilters, useDashboardFilters } from './DashboardFilters.tsx';

import { AssignedFollowUps, FollowUpCounts } from './FollowUpCounts.tsx';

type Dashboard = Outputs['operations']['dashboard'];

const Summary = ({ data }: { data: Dashboard['summary'] }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-5">
      <Stat label={t('Departures today')} value={data.today} icon={IconCalendarEvent} />
      <Stat label={t('Next 7 days')} value={data.nextSeven} icon={IconCalendarWeek} />
      <Stat label={t('Next 30 days')} value={data.nextThirty} icon={IconCalendarMonth} />
      <Stat
        label={t('Ready departures')}
        value={data.ready}
        icon={IconCircleCheck}
        tone="success"
      />
      <Stat
        label={t('At-risk departures')}
        value={data.atRisk}
        icon={IconAlertTriangle}
        tone="warning"
      />
      <Stat label={t('Blocked departures')} value={data.blocked} icon={IconCircleX} tone="danger" />
      <Stat
        label={t('Overdue operational tasks')}
        value={data.overdueTasks}
        icon={IconClockExclamation}
        tone="warning"
      />
      <Stat
        label={t('Outstanding supplier confirmations')}
        value={data.supplierConfirmations}
        icon={IconBuildingStore}
        tone="warning"
      />
      <Stat
        label={t('Unresolved resource conflicts')}
        value={data.resourceConflicts}
        icon={IconTruck}
        tone="danger"
      />
    </div>
  );
};

const DashboardSummary = ({ data }: { data: Dashboard }) => {
  const { t } = useTranslation('tms');

  return (
    <Section title={t('Summary for selected departures')}>
      <p className="text-sm text-muted-foreground">
        {t('Dates and times in {{timezone}}. Checked {{time}}.', {
          timezone: data.timezone,
          time: scheduledTime(data.checkedLocal),
        })}
      </p>
      <Summary data={data.summary} />
      <FollowUpCounts counts={data.summary.supplierFollowUps} />
      <p className="text-sm text-muted-foreground">
        {t('Ready means no current blockers or warnings. Sign-off is shown separately.')}
      </p>
    </Section>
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

  return (
    <Page icon={IconLayoutDashboard} crumbs={[{ label: t('Departure operations') }]}>
      <div className="grid min-w-0 gap-4 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">{t('Departure operations')}</h1>
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => {
              if (trail.length) setTrail([]);
              else void query.refetch();
            }}
          >
            <IconRefresh />
            {t('Refresh')}
          </Button>
        </div>
        <DashboardFilters
          key={JSON.stringify(filters)}
          active={filters}
          dates={data}
          change={(next) => {
            void setFilters(next);
            setTrail([]);
          }}
        />
        <ErrorText error={query.error} />
        {query.isFetching && (
          <output className="text-sm">{t('Checking departure readiness')}</output>
        )}
        {data && (
          <>
            <AssignedFollowUps items={data.assignedSupplierFollowUps} />
            <DashboardSummary data={data} />
            <Section title={t('Matching departures: {{count}}', { count: data.summary.total })}>
              {data.items.length ? (
                data.items.map((departure) => (
                  <DashboardDeparture key={departure.id} departure={departure} />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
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
