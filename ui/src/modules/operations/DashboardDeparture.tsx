import {
  type Icon,
  IconAlertTriangle,
  IconBuildingStore,
  IconCalendarEvent,
  IconChecklist,
  IconCircleCheck,
  IconCircleX,
  IconClockExclamation,
  IconClockHour4,
  IconListDetails,
  IconSteeringWheel,
  IconUsers,
} from '@tabler/icons-react';
import { Badge, buttonVariants, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { day, scheduledTime } from '~/lib/format.ts';
import { sayOf } from '~/lib/mutate.ts';
import { DEPARTURE, RESOURCE, detailPath } from '~/lib/records.ts';

import { useRiskLabel } from './DashboardFilters.tsx';
import { FollowUpCounts } from './FollowUpCounts.tsx';

type Row = Outputs['operations']['dashboard']['items'][number];

type Resource = Row['vehicles'][number];

const LINK = 'break-words text-foreground underline-offset-2 hover:underline';

const ResourceLinks = ({ items, availability }: { items: Resource[]; availability?: boolean }) => {
  const { t } = useTranslation('tms');

  return items.length ? (
    <ul className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
      {items.map(({ id, name }) => (
        <li key={id} className="min-w-0">
          <Link
            className={LINK}
            to={`${detailPath(RESOURCE)(id)}?tab=${availability ? 'availability' : 'assignments'}`}
          >
            {name}
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <span className="text-muted-foreground">{t('None assigned')}</span>
  );
};

const Issues = ({
  heading,
  notes,
  danger,
}: {
  heading: string;
  notes: Row['blocking'];
  danger?: boolean;
}) =>
  notes.length ? (
    <div
      className={cn(
        'rounded-md border px-3 py-1.5',
        danger ? 'border-destructive/30 bg-destructive/5' : 'border-warning/40 bg-warning/5',
      )}
    >
      <h4
        className={cn(
          'flex items-center gap-1.5 font-medium',
          danger ? 'text-destructive-text' : 'text-warning-text',
        )}
      >
        {danger ? <IconCircleX className="size-4" /> : <IconAlertTriangle className="size-4" />}
        {heading}
      </h4>
      <ul className="mt-1 list-disc break-words pl-5">
        {notes.map((note) => (
          <li key={note.reason}>{sayOf(note)}</li>
        ))}
      </ul>
    </div>
  ) : null;

const scheduleLabel = (date: string, time: string | null) =>
  time ? scheduledTime(`${date}T${time}`) : day(date);

const ReadinessDetails = ({ departure }: { departure: Row }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid gap-2 text-sm">
      <Issues heading={t('Blocking issues')} notes={departure.blocking} danger />
      {departure.conflicts.length > 0 && <ResourceLinks items={departure.conflicts} availability />}
      <Issues heading={t('Warnings')} notes={departure.warnings} />
      {departure.advisories.length > 0 && (
        <div>
          <h4 className="font-medium">{t('Advisory resource unavailability')}</h4>
          <ResourceLinks items={departure.advisories} availability />
        </div>
      )}
      {departure.readyAt && departure.risk === 'blocked' && (
        <p className="text-destructive-text">
          {t('This departure was signed off earlier. Resolve the blockers before starting.')}
        </p>
      )}
    </div>
  );
};

const AssignedResources = ({ departure }: { departure: Row }) => {
  const { t } = useTranslation('tms');

  const resources = [
    { label: t('Vehicles'), items: departure.vehicles },
    { label: t('Guides'), items: departure.guides },
    { label: t('Drivers'), items: departure.drivers },
  ];

  return (
    <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 text-sm">
      {resources.map((group) => (
        <div key={group.label} className="flex min-w-0 gap-1.5">
          <dt className="shrink-0 text-muted-foreground">{group.label}:</dt>
          <dd className="min-w-0">
            <ResourceLinks items={group.items} />
          </dd>
        </div>
      ))}
    </dl>
  );
};

const TONES = { blocked: 'destructive', at_risk: 'warning', ready: 'success' } as const;

const EDGES = {
  blocked: 'border-l-destructive',
  at_risk: 'border-l-warning',
  ready: 'border-l-success',
} as const;

/** One fact about the departure, its icon beside it; `alert` when it needs action. */
const Fact = ({
  icon: FactIcon,
  alert = false,
  children,
}: {
  icon: Icon;
  alert?: boolean;
  children: string;
}) => (
  <li
    className={cn(
      'flex items-center gap-1 text-muted-foreground',
      alert && 'font-medium text-destructive-text',
    )}
  >
    <FactIcon className="size-4 shrink-0" />
    <span>{children}</span>
  </li>
);

const Facts = ({ departure }: { departure: Row }) => {
  const { t } = useTranslation('tms');
  const { suppliers } = departure;

  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <Fact icon={IconUsers}>
        {t('Confirmed passengers: {{count}}', { count: departure.confirmedPassengers })}
      </Fact>
      <Fact icon={departure.readyAt ? IconCircleCheck : IconClockHour4}>
        {departure.readyAt ? t('Signed off') : t('Awaiting sign-off')}
      </Fact>
      {suppliers.outstanding > 0 && (
        <Fact icon={IconBuildingStore} alert>
          {t('Supplier confirmations outstanding: {{count}}', { count: suppliers.outstanding })}
        </Fact>
      )}
      {suppliers.partial > 0 && (
        <Fact icon={IconBuildingStore} alert>
          {t('Partial supplier confirmations: {{count}}', { count: suppliers.partial })}
        </Fact>
      )}
      {suppliers.overdue > 0 && (
        <Fact icon={IconBuildingStore} alert>
          {t('Supplier confirmations past deadline: {{count}}', { count: suppliers.overdue })}
        </Fact>
      )}
      {departure.overdueTasks > 0 && (
        <Fact icon={IconClockExclamation} alert>
          {t('Overdue tasks: {{count}}', { count: departure.overdueTasks })}
        </Fact>
      )}
    </ul>
  );
};

const Workflows = ({ path }: { path: string }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const workflow = buttonVariants({ variant: 'ghost', size: 'sm' });

  return (
    <nav aria-label={t('Departure workflows')} className="flex flex-wrap gap-1">
      <Link className={workflow} to={`${path}?tab=readiness`}>
        <IconChecklist />
        {t('Readiness, suppliers and tasks')}
      </Link>
      <Link className={workflow} to={`${path}?tab=team`}>
        <IconSteeringWheel />
        {t('Team and vehicles')}
      </Link>
      {can('tms.booking.view') && (
        <Link className={workflow} to={`${path}?tab=manifest`}>
          <IconListDetails />
          {t('Manifest')}
        </Link>
      )}
    </nav>
  );
};

/** One departure on a few lines: what it is, who goes, who runs it and what stops it leaving. */
export const DashboardDeparture = ({
  departure,
  selected,
  children,
}: {
  departure: Row;
  selected: boolean;
  children: ReactNode;
}) => {
  const riskLabel = useRiskLabel();
  const path = detailPath(DEPARTURE)(departure.id);

  return (
    <article
      aria-label={departure.code}
      className={cn(
        'grid min-w-0 gap-2 rounded-lg border border-l-4 bg-background px-4 py-3',
        EDGES[departure.risk],
        selected && 'bg-primary/10',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {children}
          <h3 className="font-semibold break-words">
            <Link to={path} className={LINK}>
              {departure.code}
            </Link>{' '}
            <span className="text-muted-foreground">·</span> {departure.tourName}
          </h3>
          <StatusBadge status={departure.status} />
          <Badge variant={TONES[departure.risk]}>{riskLabel(departure.risk)}</Badge>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <IconCalendarEvent className="size-4 shrink-0" />
            {scheduleLabel(departure.startDate, departure.departureTime)} –{' '}
            {scheduleLabel(departure.endDate, departure.returnTime)}
          </span>
        </div>
        <Workflows path={path} />
      </header>
      <Facts departure={departure} />
      <AssignedResources departure={departure} />
      {Object.values(departure.supplierFollowUps).some((count) => count > 0) && (
        <FollowUpCounts counts={departure.supplierFollowUps} busy />
      )}
      <ReadinessDetails departure={departure} />
    </article>
  );
};
