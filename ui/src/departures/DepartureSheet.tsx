import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FormInput, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Departure, Tour } from '../lib/api.ts';
import { int, optional, optionalInstant, text } from '../lib/form.ts';
import { localInput } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const fieldsOf = (form: FormData) => ({
  startDate: text(form, 'startDate'),
  endDate: text(form, 'endDate') || undefined,
  departureTime: optional(form, 'departureTime'),
  returnTime: optional(form, 'returnTime'),
  minParticipants: int(form, 'minParticipants'),
  bookingCutoff: optionalInstant(form, 'bookingCutoff'),
  notes: text(form, 'notes'),
});

const DepartureFields = ({ departure, tour }: { departure?: Departure; tour?: Tour }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid grid-cols-2 gap-3">
      <FormInput
        label={t('Starts')}
        name="startDate"
        type="date"
        required
        defaultValue={departure?.startDate}
      />
      <FormInput
        label={t('Ends (empty: from the tour length)')}
        name="endDate"
        type="date"
        defaultValue={departure?.endDate}
      />
      <FormInput
        label={t('Leaves at')}
        name="departureTime"
        type="time"
        defaultValue={departure?.departureTime ?? ''}
      />
      <FormInput
        label={t('Returns at')}
        name="returnTime"
        type="time"
        defaultValue={departure?.returnTime ?? ''}
      />
      {!departure && (
        <FormInput
          label={t('Seats')}
          name="capacity"
          type="number"
          min={1}
          required
          defaultValue={tour?.maxGroupSize ?? ''}
        />
      )}
      {!departure && <FormInput label={t('Code (empty: generated)')} name="code" />}
      <FormInput
        label={t('Fewest participants')}
        name="minParticipants"
        type="number"
        min={0}
        defaultValue={departure?.minParticipants ?? tour?.minGroupSize ?? 1}
      />
      <FormInput
        label={t('Booking closes')}
        name="bookingCutoff"
        type="datetime-local"
        defaultValue={localInput(departure?.bookingCutoff ?? null)}
      />
      <div className="col-span-2">
        <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={departure?.notes} />
      </div>
    </div>
  );
};

/** A new departure of `tour`, or a change to `departure`. */
export const DepartureSheet = ({
  tour,
  departure,
  open,
  onClose,
}: {
  tour?: Tour;
  departure?: Departure;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const after = useAfterChange([orpc.departures.key()], onClose);

  const create = useMutation(
    orpc.departures.create.mutationOptions({
      ...after,
      onSuccess: (saved) => {
        after.onSuccess();
        void navigate(`/tms/departures/${saved.id}`);
      },
    }),
  );

  const update = useMutation(orpc.departures.update.mutationOptions(after));
  const { error, isPending } = departure ? update : create;

  const save = (form: FormData) => {
    if (departure) update.mutate({ id: departure.id, ...fieldsOf(form) });
    else if (tour)
      create.mutate({
        tourId: tour.id,
        capacity: int(form, 'capacity'),
        code: text(form, 'code') || undefined,
        ...fieldsOf(form),
      });
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={departure ? departure.code : t('New departure')}
    >
      <SaveForm save={save} error={error} pending={isPending}>
        <DepartureFields departure={departure} tour={tour} />
      </SaveForm>
    </FormSheet>
  );
};
