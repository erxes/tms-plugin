import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendarEvent,
  IconCalendarX,
  IconClock,
  IconNotes,
  IconUsers,
} from '@tabler/icons-react';
import type { TDataValue, TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormDate, FormDateTime, FormTime } from '~/components/DateFields.tsx';
import { TourPicker } from '~/components/RecordPickers.tsx';
import type { Departure, Tour } from '~/lib/api.ts';
import { int, optional, optionalInstant, text } from '~/lib/form.ts';
import { localInput } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { FieldRows } from '@/fields/FieldRows.tsx';

const fieldsOf = (form: FormData) => ({
  startDate: text(form, 'startDate'),
  endDate: text(form, 'endDate') || undefined,
  departureTime: optional(form, 'departureTime'),
  returnTime: optional(form, 'returnTime'),
  bookingCutoff: optionalInstant(form, 'bookingCutoff'),
  notes: text(form, 'notes'),
});

/** The start and end. A new start empties the end, so the departure keeps its length unless one is picked. */
const Dates = ({ departure }: { departure?: Departure }) => {
  const { t } = useTranslation('tms');
  const [moves, setMoves] = useState(0);

  return (
    <>
      <FormDate
        label={t('Starts')}
        icon={IconCalendarEvent}
        name="startDate"
        required
        defaultValue={departure?.startDate}
        onChange={() => setMoves(moves + 1)}
      />
      <FormDate
        key={moves}
        label={t('Ends')}
        icon={IconCalendarEvent}
        name="endDate"
        hint={
          departure
            ? t('Leave empty to keep its length.')
            : t('Leave empty to use the tour length.')
        }
        defaultValue={moves ? '' : departure?.endDate}
      />
    </>
  );
};

/** A new departure's seats: the tour's group size until the member types them. */
const NewSeats = ({ tour }: { tour?: Tour }) => {
  const { t } = useTranslation('tms');
  const [seats, setSeats] = useState<string | null>(null);

  return (
    <FormInput
      label={t('Seats')}
      icon={IconUsers}
      name="capacity"
      type="number"
      min={1}
      required
      value={seats ?? tour?.maxGroupSize ?? ''}
      onChange={(event) => setSeats(event.target.value)}
    />
  );
};

const DepartureOptions = ({ departure }: { departure?: Departure }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery({ ...orpc.settings.get.queryOptions(), enabled: !departure });
  const closeHours = departure ? null : settings.data?.salesCloseHours;

  return (
    <MoreFields>
      <OptionalSection
        label={t('Times and sales cutoff')}
        icon={IconClock}
        filled={!!(departure?.departureTime || departure?.returnTime || departure?.bookingCutoff)}
      >
        <FormTime
          label={t('Leaves at')}
          icon={IconClock}
          name="departureTime"
          defaultValue={departure?.departureTime ?? ''}
        />
        <FormTime
          label={t('Returns at')}
          icon={IconClock}
          name="returnTime"
          defaultValue={departure?.returnTime ?? ''}
        />
        <FormDateTime
          label={t('Sales close')}
          icon={IconCalendarX}
          name="bookingCutoff"
          hint={
            closeHours
              ? t(
                  'Leave empty to close sales {{hours}} hours before the start, as set in Settings.',
                  {
                    hours: closeHours,
                  },
                )
              : undefined
          }
          defaultValue={localInput(departure?.bookingCutoff ?? null)}
        />
      </OptionalSection>
      <OptionalSection label={t('Notes')} icon={IconNotes} filled={!!departure?.notes}>
        <FormTextarea
          label={t('Notes')}
          icon={IconNotes}
          name="notes"
          rows={3}
          defaultValue={departure?.notes}
        />
      </OptionalSection>
    </MoreFields>
  );
};

export const DepartureEdit = ({
  departure,
  onDone,
}: {
  departure: Departure;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.departures.update.mutationOptions(
      useAfterChange(
        [
          orpc.departures.key(),
          orpc.assignments.key(),
          orpc.operations.key(),
          orpc.resourceUnavailability.conflicts.key(),
        ],
        onDone,
      ),
    ),
  );

  return (
    <SaveForm
      lockWhileSaving
      save={(form) =>
        update.mutate({
          id: departure.id,
          minParticipants: int(form, 'minParticipants') || 1,
          ...fieldsOf(form),
        })
      }
      error={update.error}
      pending={update.isPending}
      onCancel={onDone}
    >
      <FormGroup title={t('Departure details')}>
        <Dates departure={departure} />
        <FormInput
          label={t('Min guests')}
          icon={IconUsers}
          name="minParticipants"
          type="number"
          min={1}
          defaultValue={departure.minParticipants}
        />
      </FormGroup>
      <DepartureOptions departure={departure} />
    </SaveForm>
  );
};

export const DepartureNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const given = typeof defaults.tourId === 'string' ? defaults.tourId : '';
  const [picked, setPicked] = useState('');
  const [values, setValues] = useState<Record<string, TDataValue>>({});
  const tourId = given || picked;

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId } }),
    enabled: Boolean(tourId),
  });

  const create = useMutation(
    orpc.departures.create.mutationOptions(
      useAfterChange([orpc.departures.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({
      tourId: given || text(form, 'tourId'),
      capacity: int(form, 'capacity'),
      minParticipants: tour.data?.minGroupSize ?? 1,
      ...fieldsOf(form),
      bookingCutoff: optionalInstant(form, 'bookingCutoff') ?? undefined,
      values,
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create departure')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Departure details')}>
        {!given && (
          <TourPicker name="tourId" required onChange={(choice) => setPicked(choice?.id ?? '')} />
        )}
        <Dates />
        <NewSeats tour={tour.data} />
      </FormGroup>
      <DepartureOptions />
      <FieldRows recordType="tms.departure" appliesTo={{}} values={values} onChange={setValues} />
    </SaveForm>
  );
};
