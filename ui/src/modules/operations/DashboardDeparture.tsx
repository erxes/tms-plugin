import { Badge, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, label, scheduledTime } from '~/lib/format.ts';
import { sayOf } from '~/lib/mutate.ts';
import { DEPARTURE, RESOURCE, detailPath } from '~/lib/records.ts';

import { FollowUpCounts } from './FollowUpCounts.tsx';

type Row = Outputs['operations']['dashboard']['items'][number];

type Resource = Row['vehicles'][number];

const LINK = 'break-words text-foreground underline underline-offset-2';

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
    <div>
      <h4 className={cn('font-medium', danger && 'text-destructive-text')}>{heading}</h4>
      <ul className="list-disc break-words pl-5">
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
    <dl className="grid min-w-0 gap-1">
      {resources.map((group) => (
        <div key={group.label} className="grid min-w-0 grid-cols-2 gap-1">
          <dt className="font-medium break-words">{group.label}</dt>
          <dd>
            <ResourceLinks items={group.items} />
          </dd>
        </div>
      ))}
    </dl>
  );
};

const TONES = { blocked: 'destructive', at_risk: 'warning', ready: 'success' } as const;

export const DashboardDeparture = ({ departure }: { departure: Row }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const path = detailPath(DEPARTURE)(departure.id);

  return (
    <article
      aria-label={departure.code}
      className="grid min-w-0 gap-3 rounded-lg border p-3 sm:p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">
            <Link to={path} className={LINK}>
              {departure.code}
            </Link>{' '}
            · {departure.tourName}
          </h3>
          <p className="text-sm text-muted-foreground">
            {scheduleLabel(departure.startDate, departure.departureTime)} –{' '}
            {scheduleLabel(departure.endDate, departure.returnTime)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="muted">{label(departure.status)}</Badge>
          <Badge variant={TONES[departure.risk]}>
            {departure.risk === 'blocked'
              ? t('Blocked readiness', 'Blocked')
              : label(departure.risk)}
          </Badge>
        </div>
      </header>
      <div className="grid min-w-0 gap-3 text-sm md:grid-cols-2">
        <div className="grid content-start gap-1">
          <p>{t('Confirmed passengers: {{count}}', { count: departure.confirmedPassengers })}</p>
          <p>{departure.readyAt ? t('Signed off') : t('Awaiting sign-off')}</p>
          <p>
            {t('Supplier confirmations outstanding: {{count}}', {
              count: departure.suppliers.outstanding,
            })}
          </p>
          {departure.suppliers.partial > 0 && (
            <p>
              {t('Partial supplier confirmations: {{count}}', {
                count: departure.suppliers.partial,
              })}
            </p>
          )}
          {departure.suppliers.overdue > 0 && (
            <p>
              {t('Supplier confirmations past deadline: {{count}}', {
                count: departure.suppliers.overdue,
              })}
            </p>
          )}
          <p>{t('Overdue tasks: {{count}}', { count: departure.overdueTasks })}</p>
        </div>
        <AssignedResources departure={departure} />
      </div>
      {Object.values(departure.supplierFollowUps).some((count) => count > 0) && (
        <FollowUpCounts counts={departure.supplierFollowUps} />
      )}
      <ReadinessDetails departure={departure} />
      <nav aria-label={t('Departure workflows')} className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <Link className={LINK} to={`${path}?tab=readiness`}>
          {t('Readiness, suppliers and tasks')}
        </Link>
        <Link className={LINK} to={`${path}?tab=team`}>
          {t('Team and vehicles')}
        </Link>
        {can('tms.booking.view') && (
          <Link className={LINK} to={`${path}?tab=manifest`}>
            {t('Manifest')}
          </Link>
        )}
      </nav>
    </article>
  );
};
