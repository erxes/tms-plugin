import {
  IconCalendarEvent,
  IconChecklist,
  IconCircleCheck,
  IconClock,
  IconMap2,
  IconNotes,
  IconUsers,
  IconUsersGroup,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, Loaded, PanelTitle, RecordLink, TabBody } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { dateTime, day } from '../lib/format.ts';
import { usePanelForm } from '../lib/panelForm.ts';
import { DEPARTURE, TOUR } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { Assignments } from './Assignments.tsx';
import { DepartureForm, isAction } from './DepartureActions.tsx';
import { DepartureBookings } from './DepartureBookings.tsx';
import { DepartureEdit } from './DepartureForm.tsx';
import { Costs } from './Costs.tsx';
import { Manifest } from './Manifest.tsx';
import { Readiness } from './Readiness.tsx';

/** The departure the panel shows; its slots share this one query. */
const useDeparture = (id: string) => useQuery(orpc.departures.get.queryOptions({ input: { id } }));

export const DepartureTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useDeparture(contentId)} title={(departure) => departure.code} />
);

const TourName = ({ tourId }: { tourId: string }) => {
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id: tourId } }));

  return (
    <RecordLink contentType={TOUR} contentId={tourId}>
      {tour.data?.name ?? '…'}
    </RecordLink>
  );
};

const Summary = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');

  const dates =
    departure.startDate === departure.endDate
      ? day(departure.startDate)
      : `${day(departure.startDate)} – ${day(departure.endDate)}`;

  return (
    <PanelSection title={t('Departure')}>
      <Field label="Tour" icon={IconMap2}>
        <TourName tourId={departure.tourId} />
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={departure.status} />
        {departure.cancelReason}
      </Field>
      <Field label="Dates" icon={IconCalendarEvent}>
        {dates}
      </Field>
      <Field label="Times" icon={IconClock}>
        {[departure.departureTime, departure.returnTime].filter(Boolean).join(' – ')}
      </Field>
      <Field label="Seats" icon={IconUsers}>
        {t('{{available}} of {{capacity}} free: {{confirmed}} confirmed, {{held}} held', {
          available: departure.availableSeats,
          capacity: departure.capacity,
          confirmed: departure.confirmedSeats,
          held: departure.heldSeats,
        })}
      </Field>
      <Field label="Fewest participants" icon={IconUsersGroup}>
        {departure.minParticipants}
      </Field>
      <Field label="Ready" icon={IconChecklist}>
        {departure.readyAt ? dateTime(departure.readyAt) : t('No')}
      </Field>
      {departure.notes && (
        <Field label="Notes" icon={IconNotes}>
          {departure.notes}
        </Field>
      )}
    </PanelSection>
  );
};

const CHANGEABLE = new Set(['draft', 'open', 'closed']);

/** The Detail tab: the departure's facts, its schedule to change, or the form its menu opened. */
const DepartureBody = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { form, close } = usePanelForm(DEPARTURE, departure.id);

  if (isAction(form)) return <DepartureForm departure={departure} action={form} onDone={close} />;

  return (
    <>
      <Summary departure={departure} />
      {can('tms.departure.manage') && CHANGEABLE.has(departure.status) && (
        <PanelSection title={t('Schedule')}>
          <DepartureEdit key={new Date(departure.updatedAt).getTime()} departure={departure} />
        </PanelSection>
      )}
    </>
  );
};

export const DepartureDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useDeparture(contentId)}>
    {(departure) => <DepartureBody departure={departure} />}
  </Loaded>
);

const tab =
  (Body: (props: { departure: Departure }) => ReactNode) =>
  ({ contentId }: TRecordSlotProps) => (
    <Loaded query={useDeparture(contentId)}>
      {(departure) => (
        <TabBody>
          <Body departure={departure} />
        </TabBody>
      )}
    </Loaded>
  );

export const DepartureBookingsTab = tab(DepartureBookings);
export const DepartureManifestTab = tab(Manifest);
export const DepartureReadinessTab = tab(Readiness);
export const DepartureTeamTab = tab(Assignments);

const CostsOrLocked = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  if (!can('tms.cost.view')) {
    return <p className="text-xs text-muted-foreground">{t('You need the cost permission.')}</p>;
  }

  return <Costs departure={departure} />;
};

export const DepartureCostsTab = tab(CostsOrLocked);
