import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendarEvent,
  IconCalendarX,
  IconClock,
  IconMap2,
  IconNotes,
  IconUsers,
} from '@tabler/icons-react';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { FormDate, FormDateTime, FormTime } from '~/components/DateFields.tsx';
import type { Departure, Tour } from '~/lib/api.ts';
import { int, optional, optionalInstant, text } from '~/lib/form.ts';
import { localInput } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const fieldsOf = (form: FormData) => ({
  startDate: text(form, 'startDate'),
  endDate: text(form, 'endDate') || undefined,
  departureTime: optional(form, 'departureTime'),
  returnTime: optional(form, 'returnTime'),
  bookingCutoff: optionalInstant(form, 'bookingCutoff'),
  notes: text(form, 'notes'),
});

const DepartureFields = ({ departure, tour }: { departure?: Departure; tour?: Tour }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery({ ...orpc.settings.get.queryOptions(), enabled: !departure });
  const closeHours = departure ? null : settings.data?.salesCloseHours;

  return (
    <>
      <FormDate
        label={t('Starts')}
        icon={IconCalendarEvent}
        name="startDate"
        required
        defaultValue={departure?.startDate}
      />
      <FormDate
        label={t('Ends')}
        icon={IconCalendarEvent}
        name="endDate"
        hint={departure ? undefined : t('Leave empty to use the tour length.')}
        defaultValue={departure?.endDate}
      />
      {!departure && (
        <FormInput
          label={t('Seats')}
          icon={IconUsers}
          name="capacity"
          type="number"
          min={1}
          required
          defaultValue={tour?.maxGroupSize ?? ''}
        />
      )}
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
      {departure && (
        <FormInput
          label={t('Min guests')}
          icon={IconUsers}
          name="minParticipants"
          type="number"
          min={1}
          defaultValue={departure.minParticipants}
        />
      )}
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
      <FormTextarea
        label={t('Notes')}
        icon={IconNotes}
        name="notes"
        rows={3}
        defaultValue={departure?.notes}
      />
    </>
  );
};

export const DepartureEdit = ({
  departure,
  onDone,
}: {
  departure: Departure;
  onDone: () => void;
}) => {
  const update = useMutation(
    orpc.departures.update.mutationOptions(useAfterChange([orpc.departures.key()], onDone)),
  );

  return (
    <SaveForm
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
      <DepartureFields departure={departure} />
    </SaveForm>
  );
};

const TourPicker = ({
  rows,
  value,
  onPick,
}: {
  rows: Tour[];
  value: string;
  onPick: (tourId: string) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormSelect
      label={t('Tour')}
      icon={IconMap2}
      name="tourId"
      required
      defaultValue={value}
      onChange={onPick}
      options={rows.map((row) => row.id)}
      names={Object.fromEntries(rows.map((row) => [row.id, `${row.code} · ${row.name}`]))}
    />
  );
};

const useTours = () => {
  const tours = useQuery(orpc.tours.list.queryOptions({ input: { limit: 200 } }));

  return {
    loaded: !tours.isPending,
    rows: (tours.data?.items ?? []).filter((tour) => tour.status !== 'archived'),
  };
};

export const DepartureNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const given = typeof defaults.tourId === 'string' ? defaults.tourId : '';
  const tours = useTours();
  const [picked, setPicked] = useState('');
  const tourId = given || picked || (tours.rows[0]?.id ?? '');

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
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create departure')}
      onCancel={onCancel}
    >
      {!given && tours.loaded && <TourPicker rows={tours.rows} value={tourId} onPick={setPicked} />}
      <DepartureFields key={tour.data?.id ?? 'none'} tour={tour.data} />
    </SaveForm>
  );
};
