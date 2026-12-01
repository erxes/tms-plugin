import {
  IconBed,
  IconCake,
  IconCalendarX,
  IconCategory,
  IconFirstAidKit,
  IconFlag,
  IconHeartHandshake,
  IconId,
  IconMail,
  IconPhone,
  IconPlus,
  IconToolsKitchen2,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect, SaveForm } from '~/components/Forms.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { optional, text } from '~/lib/form.ts';
import { fullName, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, PASSENGER_TYPES, ROOM_PREFERENCES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { RowButton } from '~/components/Cells.tsx';
import { ContactName } from '~/components/ContactName.tsx';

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

const personOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  phone: text(form, 'phone'),
  email: text(form, 'email') || undefined,
});

/** `none` clears a roommate: the form's picker has no empty choice. */
const NOBODY = 'none';

const roommateOf = (form: FormData) =>
  form.has('shareWithId')
    ? {
        shareWithId: [NOBODY, ''].includes(text(form, 'shareWithId'))
          ? null
          : text(form, 'shareWithId'),
      }
    : {};

const fieldsOf = (form: FormData) => ({
  passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
  roomType: oneOf(ROOM_PREFERENCES, text(form, 'roomType')),
  nationality: text(form, 'nationality'),
  dietaryRequirements: text(form, 'dietaryRequirements'),
  specialRequirements: text(form, 'specialRequirements'),
  ...personalOf(form),
});

/** Another passenger of the booking to room with, picked when editing one. */
const Roommate = ({ booking, passenger }: { booking: BookingDetail; passenger: Passenger }) => {
  const { t } = useTranslation('tms');
  const others = booking.passengers.filter((other) => other.id !== passenger.id);

  if (!others.length) return null;

  return (
    <FormSelect
      icon={IconUsers}
      label={t('Share with')}
      name="shareWithId"
      options={[NOBODY, ...others.map((other) => other.id)]}
      names={{
        [NOBODY]: t('Nobody'),
        ...Object.fromEntries(others.map((other): [string, string] => [other.id, fullName(other)])),
      }}
      defaultValue={passenger.shareWithId ?? NOBODY}
    />
  );
};

type Personal = Pick<
  Passenger,
  'birthDate' | 'emergencyContact' | 'documentType' | 'documentNumber' | 'documentExpiry'
>;

const PersonalFields = ({ passenger }: { passenger?: Personal }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormDate
        icon={IconCake}
        label={t('Birth date')}
        name="birthDate"
        defaultValue={passenger?.birthDate ?? ''}
      />
      <FormInput
        icon={IconFirstAidKit}
        label={t('Emergency')}
        name="emergencyContact"
        defaultValue={passenger?.emergencyContact}
      />
      <FormGroup title={t('Travel document')}>
        <FormInput
          icon={IconId}
          label={t('Type')}
          name="documentType"
          placeholder={t('Passport')}
          defaultValue={passenger?.documentType}
        />
        <FormInput
          icon={IconId}
          label={t('Number')}
          name="documentNumber"
          defaultValue={passenger?.documentNumber}
        />
        <FormDate
          icon={IconCalendarX}
          label={t('Expires')}
          name="documentExpiry"
          defaultValue={passenger?.documentExpiry ?? ''}
        />
      </FormGroup>
    </>
  );
};

const PassengerFields = ({ passenger }: { passenger?: Passenger }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <>
      {!passenger && (
        <>
          <FormInput icon={IconUser} label={t('First name')} name="firstName" required />
          <FormInput icon={IconUser} label={t('Last name')} name="lastName" />
          <FormInput icon={IconPhone} label={t('Phone')} name="phone" type="tel" />
          <FormInput icon={IconMail} label={t('Email')} name="email" type="email" />
        </>
      )}
      <FormSelect
        icon={IconCategory}
        label={t('Type')}
        name="passengerType"
        options={PASSENGER_TYPES}
        defaultValue={passenger?.passengerType ?? 'adult'}
      />
      <FormSelect
        icon={IconBed}
        label={t('Room')}
        name="roomType"
        options={ROOM_PREFERENCES}
        defaultValue={passenger?.roomType ?? 'twin'}
      />
      <FormInput
        icon={IconFlag}
        label={t('Nationality')}
        name="nationality"
        defaultValue={passenger?.nationality}
      />
      <FormInput
        icon={IconToolsKitchen2}
        label={t('Diet')}
        name="dietaryRequirements"
        defaultValue={passenger?.dietaryRequirements}
      />
      <FormInput
        icon={IconHeartHandshake}
        label={t('Other needs')}
        name="specialRequirements"
        defaultValue={passenger?.specialRequirements}
      />
      {can('tms.passenger.personal') && <PersonalFields passenger={passenger} />}
    </>
  );
};

const PassengerForm = ({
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
    if (passenger) update.mutate({ id: passenger.id, ...fieldsOf(form), ...roommateOf(form) });
    else add.mutate({ bookingId: booking.id, ...personOf(form), ...fieldsOf(form) });
  };

  return (
    <PanelSection title={passenger ? fullName(passenger) : t('New passenger')}>
      <SaveForm
        save={save}
        error={error}
        pending={isPending}
        submit={passenger ? t('Save') : t('Add passenger')}
        onCancel={onClose}
      >
        <PassengerFields passenger={passenger} />
        {passenger && <Roommate booking={booking} passenger={passenger} />}
      </SaveForm>
    </PanelSection>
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

const PERSON: Column<Passenger> = {
  header: 'Passenger',
  cell: (row) => (
    <ContactName
      kind="customer"
      id={row.customerId}
      name={`${row.firstName} ${row.lastName}`.trim()}
    />
  ),
};

const editColumn = (open: (row: Passenger) => void): Column<Passenger> => ({
  header: 'Travel details',
  cell: (row) => <RowButton onClick={() => open(row)}>{label(row.passengerType)}</RowButton>,
});

const TYPE: Column<Passenger> = { header: 'Type', cell: (row) => label(row.passengerType) };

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

  if (editing) {
    return (
      <PassengerForm
        booking={booking}
        passenger={editing === 'new' ? undefined : editing}
        onClose={() => setEditing(null)}
      />
    );
  }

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
          PERSON,
          manage ? editColumn(setEditing) : TYPE,
          ...COLUMNS,
          ...(manage ? [REMOVE] : []),
        ]}
        empty={t('No passengers')}
      />
    </Section>
  );
};
