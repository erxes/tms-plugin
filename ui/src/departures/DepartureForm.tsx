import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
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
    <>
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
      <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={departure?.notes} />
    </>
  );
};

/** The departure's schedule and notes, changed in the Detail tab and saved with Save. */
export const DepartureEdit = ({ departure }: { departure: Departure }) => {
  const update = useMutation(
    orpc.departures.update.mutationOptions(useAfterChange([orpc.departures.key()])),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: departure.id, ...fieldsOf(form) })}
      error={update.error}
      pending={update.isPending}
    >
      <DepartureFields departure={departure} />
    </SaveForm>
  );
};

const TourPicker = ({ onPick }: { onPick: (tourId: string) => void }) => {
  const { t } = useTranslation('tms');
  const tours = useQuery(orpc.tours.list.queryOptions({ input: { limit: 200 } }));
  const rows = (tours.data?.items ?? []).filter((tour) => tour.status !== 'archived');

  return (
    <FormSelect
      label={t('Tour')}
      name="tourId"
      required
      onChange={onPick}
      options={rows.map((row) => row.id)}
      names={Object.fromEntries(rows.map((row) => [row.id, `${row.code} · ${row.name}`]))}
    />
  );
};

/** A new departure under core's "New departure" header, of the tour it was opened from or one picked. */
export const DepartureNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const given = typeof defaults.tourId === 'string' ? defaults.tourId : '';
  const [tourId, setTourId] = useState(given);
  const after = useAfterChange([orpc.departures.key()]);

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId } }),
    enabled: Boolean(tourId),
  });

  const create = useMutation(
    orpc.departures.create.mutationOptions({
      ...after,
      onSuccess: (saved) => {
        after.onSuccess();
        onCreated(saved.id);
      },
    }),
  );

  const save = (form: FormData) =>
    create.mutate({
      tourId: given || text(form, 'tourId'),
      capacity: int(form, 'capacity'),
      code: text(form, 'code') || undefined,
      ...fieldsOf(form),
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create departure')}
      onCancel={onCancel}
    >
      {!given && <TourPicker onPick={setTourId} />}
      <DepartureFields key={tour.data?.id ?? 'none'} tour={tour.data} />
    </SaveForm>
  );
};
