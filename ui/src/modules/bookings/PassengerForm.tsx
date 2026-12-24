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
  IconToolsKitchen2,
  IconUser,
  IconUserOff,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { checked, optional, text } from '~/lib/form.ts';
import { fullName } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, PASSENGER_TYPES, ROOM_PREFERENCES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export type Passenger = BookingDetail['passengers'][number];

/** What a passenger change refreshes: the booking, its departure's seats and the manifest. */
export const passengerKeys = [orpc.bookings.key(), orpc.departures.key(), orpc.operations.key()];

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
  travellerOnly: checked(form, 'travellerOnly'),
});

const fieldsOf = (form: FormData) => ({
  passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
  roomType: oneOf(ROOM_PREFERENCES, text(form, 'roomType')),
  nationality: text(form, 'nationality'),
  dietaryRequirements: text(form, 'dietaryRequirements'),
  specialRequirements: text(form, 'specialRequirements'),
  ...personalOf(form),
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
      <FormGroup title={t('Basic information')}>
        {!passenger && (
          <>
            <FormInput icon={IconUser} label={t('First name')} name="firstName" required />
            <FormInput icon={IconUser} label={t('Last name')} name="lastName" />
            <FormCheck
              label={t('Record name only')}
              icon={IconUserOff}
              hint={t('No customer record is made for them; the booking keeps its customer.')}
              name="travellerOnly"
            />
            <FormInput icon={IconPhone} label={t('Phone')} name="phone" type="tel" />
            <FormInput icon={IconMail} label={t('Email')} name="email" type="email" />
          </>
        )}
        {passenger?.travellerOnly && (
          <>
            <FormInput
              icon={IconUser}
              label={t('First name')}
              name="firstName"
              defaultValue={passenger.firstName}
              hint={t('A traveller of this booking, not a customer: the name stays here.')}
            />
            <FormInput
              icon={IconUser}
              label={t('Last name')}
              name="lastName"
              defaultValue={passenger.lastName}
            />
          </>
        )}
        <FormSelect
          icon={IconCategory}
          label={t('Type')}
          name="passengerType"
          options={PASSENGER_TYPES}
          defaultValue={passenger?.passengerType ?? 'adult'}
        />
      </FormGroup>
      <FormGroup title={t('Traveller details')}>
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
      </FormGroup>
      {can('tms.passenger.personal') && <PersonalFields passenger={passenger} />}
    </>
  );
};

/** Adds a passenger to the booking, or changes one's details. */
export const PassengerForm = ({
  booking,
  passenger,
  onClose,
}: {
  booking: BookingDetail;
  passenger?: Passenger;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange(passengerKeys, onClose);
  const add = useMutation(orpc.passengers.add.mutationOptions(after));
  const update = useMutation(orpc.passengers.update.mutationOptions(after));
  const { error, isPending } = passenger ? update : add;

  const save = (form: FormData) => {
    if (passenger) {
      update.mutate({
        id: passenger.id,
        ...fieldsOf(form),
        ...roommateOf(form),
        ...(passenger.travellerOnly && {
          firstName: text(form, 'firstName'),
          lastName: text(form, 'lastName'),
        }),
      });
    } else add.mutate({ bookingId: booking.id, ...personOf(form), ...fieldsOf(form) });
  };

  return (
    <FormSheet title={passenger ? fullName(passenger) : t('New passenger')} onClose={onClose}>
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
    </FormSheet>
  );
};
