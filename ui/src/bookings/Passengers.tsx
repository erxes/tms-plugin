import { IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, FormSheet, SaveForm } from '../components/Forms.tsx';
import { Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { BookingDetail } from '../lib/api.ts';
import { checked, optional, text } from '../lib/form.ts';
import { fullName, label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, PASSENGER_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { RowButton } from '../components/Cells.tsx';

type Passenger = BookingDetail['passengers'][number];

const keys = [orpc.bookings.key(), orpc.departures.key(), orpc.operations.key()];

/** Birth date, document and emergency contact: shown and sent only to members allowed them. */
const personalOf = (form: FormData) =>
  form.has('documentNumber')
    ? {
        birthDate: optional(form, 'birthDate'),
        documentType: text(form, 'documentType'),
        documentNumber: text(form, 'documentNumber'),
        documentExpiry: optional(form, 'documentExpiry'),
        emergencyContact: text(form, 'emergencyContact'),
      }
    : {};

const fieldsOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
  singleRoom: checked(form, 'singleRoom'),
  phone: text(form, 'phone'),
  email: text(form, 'email') || undefined,
  nationality: text(form, 'nationality'),
  dietaryRequirements: text(form, 'dietaryRequirements'),
  specialRequirements: text(form, 'specialRequirements'),
  ...personalOf(form),
});

const PersonalFields = ({ passenger }: { passenger?: Passenger }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        label={t('Birth date')}
        name="birthDate"
        type="date"
        defaultValue={passenger?.birthDate ?? ''}
      />
      <FormInput
        label={t('Emergency contact')}
        name="emergencyContact"
        defaultValue={passenger?.emergencyContact}
      />
      <FormInput
        label={t('Document type')}
        name="documentType"
        placeholder={t('Passport')}
        defaultValue={passenger?.documentType}
      />
      <FormInput
        label={t('Document number')}
        name="documentNumber"
        defaultValue={passenger?.documentNumber}
      />
      <FormInput
        label={t('Document expires')}
        name="documentExpiry"
        type="date"
        defaultValue={passenger?.documentExpiry ?? ''}
      />
    </>
  );
};

const PassengerFields = ({ passenger }: { passenger?: Passenger }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <div className="grid grid-cols-2 gap-3">
      <FormInput
        label={t('First name')}
        name="firstName"
        required
        defaultValue={passenger?.firstName}
      />
      <FormInput label={t('Last name')} name="lastName" defaultValue={passenger?.lastName} />
      <FormSelect
        label={t('Type')}
        name="passengerType"
        options={PASSENGER_TYPES}
        defaultValue={passenger?.passengerType ?? 'adult'}
      />
      <label className="flex items-center gap-2 self-end text-sm">
        <input type="checkbox" name="singleRoom" defaultChecked={passenger?.singleRoom} />
        {t('Single room')}
      </label>
      <FormInput label={t('Phone')} name="phone" type="tel" defaultValue={passenger?.phone} />
      <FormInput label={t('Email')} name="email" type="email" defaultValue={passenger?.email} />
      <FormInput
        label={t('Nationality')}
        name="nationality"
        defaultValue={passenger?.nationality}
      />
      <FormInput
        label={t('Diet')}
        name="dietaryRequirements"
        defaultValue={passenger?.dietaryRequirements}
      />
      <FormInput
        label={t('Other needs')}
        name="specialRequirements"
        defaultValue={passenger?.specialRequirements}
      />
      {can('tms.passenger.personal') && <PersonalFields passenger={passenger} />}
    </div>
  );
};

const PassengerSheet = ({
  booking,
  passenger,
  onClose,
}: {
  booking: BookingDetail;
  passenger?: Passenger;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange(keys, onClose);
  const add = useMutation(orpc.passengers.add.mutationOptions(after));
  const update = useMutation(orpc.passengers.update.mutationOptions(after));
  const { error, isPending } = passenger ? update : add;

  const save = (form: FormData) => {
    if (passenger) update.mutate({ id: passenger.id, ...fieldsOf(form) });
    else add.mutate({ bookingId: booking.id, ...fieldsOf(form) });
  };

  return (
    <FormSheet open onClose={onClose} title={passenger ? fullName(passenger) : t('New passenger')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <PassengerFields passenger={passenger} />
      </SaveForm>
    </FormSheet>
  );
};

const RemovePassenger = ({ passenger }: { passenger: Passenger }) => {
  const { t } = useTranslation('tms');
  const remove = useMutation(orpc.passengers.remove.mutationOptions(useAfterChange(keys)));

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ id: passenger.id })}
    >
      {t('Remove')}
    </Button>
  );
};

const COLUMNS: Column<Passenger>[] = [
  { header: 'Type', cell: (row) => label(row.passengerType) },
  {
    header: 'Document',
    cell: (row) =>
      row.personalHidden ? '•••' : [row.documentType, row.documentNumber].filter(Boolean).join(' '),
  },
  {
    header: 'Needs',
    cell: (row) => [row.dietaryRequirements, row.specialRequirements].filter(Boolean).join(' · '),
  },
  { header: 'Attendance', cell: (row) => <StatusBadge status={row.attendance} /> },
];

const nameColumn = (open?: (row: Passenger) => void): Column<Passenger> => ({
  header: 'Passenger',
  cell: (row) =>
    open ? <RowButton onClick={() => open(row)}>{fullName(row)}</RowButton> : fullName(row),
});

const REMOVE: Column<Passenger> = {
  header: 'Actions',
  cell: (row) => <RemovePassenger passenger={row} />,
};

/** Who travels. Adding or removing one prices the booking again. */
export const Passengers = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [editing, setEditing] = useState<Passenger | 'new' | null>(null);

  const manage =
    can('tms.booking.manage') && ['pending', 'on_hold', 'confirmed'].includes(booking.status);

  return (
    <Section
      title={t('Passengers ({{count}})', { count: booking.passengers.length })}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('Add passenger')}
          </Button>
        )
      }
    >
      <DataList
        rows={booking.passengers}
        rowKey={(row) => row.id}
        columns={[
          nameColumn(manage ? setEditing : undefined),
          ...COLUMNS,
          ...(manage ? [REMOVE] : []),
        ]}
        empty={t('No passengers')}
      />
      {editing && (
        <PassengerSheet
          booking={booking}
          passenger={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
};
