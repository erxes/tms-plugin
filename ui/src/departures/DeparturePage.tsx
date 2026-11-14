import { IconCalendarEvent } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ErrorText, Page, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { dateTime, day } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { Assignments } from './Assignments.tsx';
import { DepartureActions } from './DepartureActions.tsx';
import { DepartureBookings } from './DepartureBookings.tsx';
import { Costs } from './Costs.tsx';
import { Manifest } from './Manifest.tsx';
import { Readiness } from './Readiness.tsx';

const Figures = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');

  const dates =
    departure.startDate === departure.endDate
      ? day(departure.startDate)
      : `${day(departure.startDate)} – ${day(departure.endDate)}`;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <Stat
        label={t('Status')}
        value={<StatusBadge status={departure.status} />}
        hint={departure.cancelReason}
      />
      <Stat
        label={t('Dates')}
        value={dates}
        hint={[departure.departureTime, departure.returnTime].filter(Boolean).join(' – ')}
      />
      <Stat
        label={t('Seats')}
        value={`${departure.availableSeats} / ${departure.capacity}`}
        hint={t('{{confirmed}} confirmed, {{held}} held', {
          confirmed: departure.confirmedSeats,
          held: departure.heldSeats,
        })}
      />
      <Stat label={t('Fewest participants')} value={departure.minParticipants} />
      <Stat
        label={t('Ready')}
        value={departure.readyAt ? t('Yes') : t('No')}
        hint={departure.readyAt ? dateTime(departure.readyAt) : undefined}
      />
    </div>
  );
};

const DepartureTabs = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <Tabs defaultValue="bookings">
      <Tabs.List variant="underline">
        <Tabs.Trigger value="bookings">{t('Bookings')}</Tabs.Trigger>
        <Tabs.Trigger value="manifest">{t('Manifest')}</Tabs.Trigger>
        <Tabs.Trigger value="readiness">{t('Readiness')}</Tabs.Trigger>
        <Tabs.Trigger value="team">{t('Team and vehicles')}</Tabs.Trigger>
        {can('tms.cost.view') && <Tabs.Trigger value="costs">{t('Costs')}</Tabs.Trigger>}
      </Tabs.List>
      <Tabs.Content value="bookings">
        <div className="pt-4">
          <DepartureBookings departure={departure} />
        </div>
      </Tabs.Content>
      <Tabs.Content value="manifest">
        <div className="pt-4">
          <Manifest departure={departure} />
        </div>
      </Tabs.Content>
      <Tabs.Content value="readiness">
        <div className="pt-4">
          <Readiness departure={departure} />
        </div>
      </Tabs.Content>
      <Tabs.Content value="team">
        <div className="pt-4">
          <Assignments departure={departure} />
        </div>
      </Tabs.Content>
      {can('tms.cost.view') && (
        <Tabs.Content value="costs">
          <div className="pt-4">
            <Costs departure={departure} />
          </div>
        </Tabs.Content>
      )}
    </Tabs>
  );
};

/** One departure: seats, bookings, the passenger manifest, readiness, team and costs. */
export const DeparturePage = () => {
  const { t } = useTranslation('tms');
  const { id = '' } = useParams();
  const departure = useQuery(orpc.departures.get.queryOptions({ input: { id } }));

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: departure.data?.tourId ?? '' } }),
    enabled: Boolean(departure.data),
  });

  return (
    <Page
      icon={IconCalendarEvent}
      crumbs={[
        { label: t('Departures'), to: '/tms/departures' },
        { label: departure.data?.code ?? '…' },
      ]}
      actions={departure.data && <DepartureActions departure={departure.data} />}
    >
      <div className="flex flex-col gap-6 p-4">
        <ErrorText error={departure.error} />
        {tour.data && (
          <Link to={`/tms/tours/${tour.data.id}`} className="text-sm font-medium hover:underline">
            {tour.data.name}
          </Link>
        )}
        {departure.data && <Figures departure={departure.data} />}
        {departure.data?.notes && (
          <p className="text-sm whitespace-pre-wrap">{departure.data.notes}</p>
        )}
        {departure.data && <DepartureTabs departure={departure.data} />}
      </div>
    </Page>
  );
};
