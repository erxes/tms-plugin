import { RecordDetails } from '~/components/RecordDetails.tsx';
import { DepartureEdit } from './DepartureForm.tsx';
import {
  IconBed,
  IconCalendarEvent,
  IconChecklist,
  IconCircleCheck,
  IconClock,
  IconMap2,
  IconNotes,
  IconUsers,
  IconUsersGroup,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Editable, EditNumber, EditText } from '~/components/EditFields.tsx';
import { Field, Loaded, MemberRow, PanelTitle, RecordLink, TabBody } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { type Feature, PlanGuard, useAccess } from '~/lib/access.tsx';
import type { Departure, Inputs } from '~/lib/api.ts';
import { useCanEditRecord } from '~/lib/editRecord.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { dateTime, day } from '~/lib/format.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { DEPARTURE, TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Assignments } from './Assignments.tsx';
import { DepartureForm, isAction } from './DepartureActions.tsx';
import { DepartureBookings } from './DepartureBookings.tsx';
import { DepartureProfitability } from '@/payables/DepartureProfitability.tsx';
import { SupplierPayables } from '@/payables/SupplierPayables.tsx';
import { Costs } from './Costs.tsx';
import { Manifest } from './Manifest.tsx';
import { Readiness } from './Readiness.tsx';
import { Rooming } from './Rooming.tsx';
import { RoomsNeededText } from './RoomsNeeded.tsx';
import { Waitlist } from './Waitlist.tsx';

const useDeparture = (id: string) => useQuery(orpc.departures.get.queryOptions({ input: { id } }));

export const DepartureTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useDeparture(contentId)}
    title={(departure) => departure.code}
    status={(departure) => departure.status}
  />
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
  const { needs } = useAccess();
  const editable = useCanEditRecord(DEPARTURE, departure.status);
  const scope = `${DEPARTURE}.${departure.id}`;

  const update = useMutation(
    orpc.departures.update.mutationOptions(useAfterChange([orpc.departures.key()])),
  );

  const save = (fields: Omit<Inputs['departures']['update'], 'id'>) =>
    update.mutate({ id: departure.id, ...fields });

  const dates =
    departure.startDate === departure.endDate
      ? day(departure.startDate)
      : `${day(departure.startDate)} – ${day(departure.endDate)}`;

  return (
    <RecordDetails
      key={departure.id}
      title={t('Departure details')}
      record={{ type: DEPARTURE, id: departure.id, status: departure.status }}
      renderEdit={(done) => <DepartureEdit departure={departure} onDone={done} />}
    >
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
      {!needs('readiness') && (
        <>
          <Field label="Ready" icon={IconChecklist}>
            {departure.readyAt ? dateTime(departure.readyAt) : t('No')}
          </Field>
          <Field label="Rooms" icon={IconBed}>
            <RoomsNeededText departureId={departure.id} />
          </Field>
        </>
      )}
      {departure.readyBy && <MemberRow label="Signed off by" memberId={departure.readyBy} />}
      <Editable editable={editable}>
        <EditNumber
          label="Min guests"
          icon={IconUsersGroup}
          scope={`${scope}.minParticipants`}
          value={departure.minParticipants}
          onSave={(minParticipants) => save({ minParticipants: minParticipants || 1 })}
        />
        <EditText
          label="Notes"
          icon={IconNotes}
          scope={`${scope}.notes`}
          value={departure.notes}
          onSave={(notes) => save({ notes })}
        />
      </Editable>
      <MemberRow label="Created by" memberId={departure.createdBy} />
    </RecordDetails>
  );
};

const DepartureBody = ({ departure }: { departure: Departure }) => {
  const { form, close } = usePanelForm(DEPARTURE, departure.id);

  if (isAction(form)) return <DepartureForm departure={departure} action={form} onDone={close} />;

  return <Summary departure={departure} />;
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

/** A tab of a feature the plan may lack: the tab stays, and says which plan adds it. */
const planned =
  (feature: Feature, Body: (props: { departure: Departure }) => ReactNode) =>
  ({ departure }: { departure: Departure }) => (
    <PlanGuard feature={feature}>
      <Body departure={departure} />
    </PlanGuard>
  );

export const DepartureReadinessTab = tab(planned('readiness', Readiness));
export const DepartureRoomingTab = tab(planned('readiness', Rooming));
export const DepartureTeamTab = tab(planned('resources', Assignments));
export const DepartureWaitlistTab = tab(Waitlist);

const CostsOrLocked = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  if (!can('tms.cost.view')) {
    return <p className="text-xs text-muted-foreground">{t('You need the cost permission.')}</p>;
  }

  return (
    <>
      <DepartureProfitability departure={departure} />
      {can('tms.supplier.contract') && <SupplierPayables departure={departure} />}
      <Costs departure={departure} />
    </>
  );
};

export const DepartureCostsTab = tab(planned('costs', CostsOrLocked));
