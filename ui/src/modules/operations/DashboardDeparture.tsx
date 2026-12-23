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

const LINK = 'wrap-anywhere text-foreground underline-offset-2 hover:underline';

const ResourceLinks = ({ items, availability }: { items: Resource[]; availability?: boolean }) => {
  return (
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
    <div className="min-w-0">
      <h4 className="sr-only">{heading}</h4>
      <ul className="grid gap-1">
        {notes.map((note) => (
          <li
            key={note.reason}
            className={cn(
              'flex min-w-0 items-start gap-1.5 text-xs',
              danger ? 'text-destructive-text' : 'text-warning-text',
            )}
          >
            {danger ? (
              <IconCircleX className="size-4 shrink-0" />
            ) : (
              <IconAlertTriangle className="size-4 shrink-0" />
            )}
            <span className="wrap-anywhere">{sayOf(note)}</span>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

const scheduleLabel = (date: string, time: string | null) =>
  time ? scheduledTime(`${date}T${time}`) : day(date);

const ReadinessDetails = ({ departure }: { departure: Row }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid min-w-0 gap-1.5 text-xs empty:hidden">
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
        <p className="text-muted-foreground">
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
  ].filter(({ items }) => items.length > 0);

  if (!resources.length) return null;

  return (
    <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 text-xs">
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
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <Fact icon={IconCalendarEvent}>
        {`${scheduleLabel(departure.startDate, departure.departureTime)} – ${scheduleLabel(departure.endDate, departure.returnTime)}`}
      </Fact>
      <Fact icon={IconUsers}>
        {t('Confirmed passengers: {{count}}', { count: departure.confirmedPassengers })}
      </Fact>
      {(!departure.readyAt || departure.risk !== 'blocked') && (
        <Fact icon={departure.readyAt ? IconCircleCheck : IconClockHour4}>
          {departure.readyAt ? t('Signed off') : t('Awaiting sign-off')}
        </Fact>
      )}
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
  const workflow = buttonVariants({ variant: 'outline', size: 'sm', className: 'max-sm:flex-1' });

  return (
    <nav aria-label={t('Departure workflows')} className="flex flex-wrap gap-1.5 lg:shrink-0">
      <Link
        className={workflow}
        to={`${path}?tab=readiness`}
        aria-label={t('Readiness, suppliers and tasks')}
        title={t('Readiness, suppliers and tasks')}
      >
        <IconChecklist />
        {t('Readiness')}
      </Link>
      <Link
        className={workflow}
        to={`${path}?tab=team`}
        aria-label={t('Team and vehicles')}
        title={t('Team and vehicles')}
      >
        <IconSteeringWheel />
        {t('Team')}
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
export const DashboardDeparture = ({ departure }: { departure: Row }) => {
  const riskLabel = useRiskLabel();
  const path = detailPath(DEPARTURE)(departure.id);

  return (
    <article
      aria-label={departure.code}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-background p-3 lg:flex-row lg:items-start lg:justify-between"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <header className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="min-w-0 text-sm font-semibold wrap-anywhere">
            <Link to={path} className={LINK}>
              {departure.tourName}
            </Link>
          </h3>
          <span className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
            {departure.code}
          </span>
          <StatusBadge status={departure.status} />
          <Badge variant={TONES[departure.risk]}>{riskLabel(departure.risk)}</Badge>
        </header>
        <Facts departure={departure} />
        <AssignedResources departure={departure} />
        <FollowUpCounts counts={departure.supplierFollowUps} />
        <ReadinessDetails departure={departure} />
      </div>
      <Workflows path={path} />
    </article>
  );
};
