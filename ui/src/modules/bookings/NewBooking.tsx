import { FieldRows } from '@/fields/FieldRows.tsx';
import { BookingNotes } from './BookingNotes.tsx';
import {
  IconBed,
  IconBuildingStore,
  IconMail,
  IconPercentage,
  IconPhone,
  IconPlus,
  IconTrash,
  IconUser,
  IconUserCheck,
  IconUserOff,
  IconUsers,
  IconUserStar,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, type TDataValue, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { channelOf, ChannelSelect, useChannelsOf } from '@/channels/ChannelSelect.tsx';
import { checked, optionalNumber, text } from '~/lib/form.ts';
import { isoDay } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf, PASSENGER_TYPES, ROOM_PREFERENCES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { chosenAddons, NewBookingAddons } from './NewBookingAddons.tsx';

/** The contact, when they travel too: TMS knows a passenger by the contact's own name. */
const contactAsPassenger = (form: FormData) => {
  const [firstName = '', ...rest] = text(form, 'contactName').split(/\s+/);

  return { firstName, lastName: rest.join(' '), travellerOnly: false };
};

const typedPassenger = (form: FormData, index: number) => ({
  firstName: text(form, `firstName-${index}`),
  lastName: text(form, `lastName-${index}`),
  travellerOnly: checked(form, `travellerOnly-${index}`),
});

const passengerOf = (form: FormData, index: number, isContact: boolean) => ({
  ...(isContact ? contactAsPassenger(form) : typedPassenger(form, index)),
  passengerType: oneOf(PASSENGER_TYPES, text(form, `passengerType-${index}`)),
  roomType: oneOf(ROOM_PREFERENCES, text(form, `roomType-${index}`)),
});

const PassengerRow = ({
  id,
  number,
  isContact,
  onContact,
  onRemove,
}: {
  id: number;
  number: number;
  /** The contact is this passenger: their name and customer record are the contact's. */
  isContact: boolean;
  /** Only the first passenger may be the contact. */
  onContact?: (isContact: boolean) => void;
  onRemove?: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Passenger {{n}}', { n: number })}>
      {onContact && (
        <FormCheck
          label={t('The contact travels')}
          icon={IconUserCheck}
          hint={t('Passenger 1 is the contact above, under one customer record.')}
          name="contactTravels"
          defaultChecked={isContact}
          onChange={onContact}
        />
      )}
      {!isContact && (
        <>
          <FormInput label={t('First name')} icon={IconUser} name={`firstName-${id}`} required />
          <FormInput label={t('Last name')} icon={IconUser} name={`lastName-${id}`} />
        </>
      )}
      <FormSelect
        label={t('Type')}
        icon={IconUsers}
        name={`passengerType-${id}`}
        options={PASSENGER_TYPES}
        defaultValue="adult"
      />
      <FormSelect
        label={t('Room')}
        icon={IconBed}
        name={`roomType-${id}`}
        options={ROOM_PREFERENCES}
        defaultValue="twin"
      />
      {!isContact && (
        <FormCheck
          label={t('Record name only')}
          icon={IconUserOff}
          hint={t('No customer record is made for them; the booking keeps its customer.')}
          name={`travellerOnly-${id}`}
          defaultChecked
        />
      )}
      {onRemove && (
        <div>
          <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
            <IconTrash />
            {t('Remove passenger')}
          </Button>
        </div>
      )}
    </FormGroup>
  );
};

const OpenDeparture = ({ onPick }: { onPick: (departureId: string | undefined) => void }) => {
  const { t } = useTranslation('tms');

  return (
    <DeparturePicker
      name="departureId"
      required
      filter={{ status: 'open', from: isoDay(0) }}
      keep={(row) => row.availableSeats > 0}
      nameOf={(row) => `${row.code} · ${t('{{seats}} free', { seats: row.availableSeats })}`}
      onChange={(picked) => onPick(picked?.id)}
    />
  );
};

const ContactFields = () => {
  const { t } = useTranslation('tms');
  const [channel, setChannel] = useState<string>('direct');
  const listed = useChannelsOf(channel);

  return (
    <>
      <FormInput
        label={t('Contact')}
        icon={IconUser}
        name="contactName"
        placeholder={t('Customer name')}
        required
      />
      <FormInput label={t('Phone')} icon={IconPhone} name="contactPhone" type="tel" />
      <FormInput label={t('Email')} icon={IconMail} name="contactEmail" type="email" />
      <FormSelect
        label={t('Sold by')}
        icon={IconBuildingStore}
        name="channel"
        options={BOOKING_CHANNELS}
        defaultValue="direct"
        onChange={setChannel}
      />
      {channel === 'agent' && (
        <>
          <FormInput label={t('Agent')} icon={IconUserStar} name="agentName" />
          <FormInput
            label={t('Commission')}
            placeholder="%"
            icon={IconPercentage}
            name="commissionPercent"
            type="number"
            step="any"
            min={0}
            max={100}
          />
        </>
      )}
      {listed && (
        <ChannelSelect key={channel} kind={channel} label={t('Channel')} none={t('Our own')} />
      )}
    </>
  );
};

/** A booking on an open departure, under core's "New booking" header. It holds its seats until confirmed. */
export const BookingNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const { needs } = useAccess();
  const [rows, setRows] = useState([0]);
  // The row that is the contact, while they travel: removing it leaves the others as typed.
  const [contactRow, setContactRow] = useState<number | null>(0);
  const [values, setValues] = useState<Record<string, TDataValue>>({});
  const departureId = typeof defaults.departureId === 'string' ? defaults.departureId : undefined;
  const [picked, setPicked] = useState<string | undefined>();

  const create = useMutation(
    orpc.bookings.create.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.departures.key()], (booking: { id: string }) =>
        onCreated(booking.id),
      ),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({
      departureId: departureId ?? text(form, 'departureId'),
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail') || undefined,
      channel: oneOf(BOOKING_CHANNELS, text(form, 'channel')),
      agentName: text(form, 'agentName'),
      channelId: channelOf(form),
      commissionPercent: optionalNumber(form, 'commissionPercent') ?? undefined,
      notes: text(form, 'notes'),
      promoCode: text(form, 'promoCode') || undefined,
      passengers: rows.map((id) => passengerOf(form, id, id === contactRow)),
      addons: chosenAddons(form, rows),
      values,
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create booking')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Booking')}>
        {!departureId && <OpenDeparture onPick={setPicked} />}
        <ContactFields />
      </FormGroup>
      {rows.map((id, index) => (
        <PassengerRow
          key={id}
          id={id}
          number={index + 1}
          isContact={id === contactRow}
          onContact={index === 0 ? (travels) => setContactRow(travels ? id : null) : undefined}
          onRemove={
            rows.length > 1 ? () => setRows(rows.filter((other) => other !== id)) : undefined
          }
        />
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() => setRows([...rows, (rows.at(-1) ?? 0) + 1])}
        >
          <IconPlus />
          {t('Add passenger')}
        </Button>
      </div>
      {!needs('addons') && <NewBookingAddons departureId={departureId ?? picked} rows={rows} />}
      <BookingNotes />
      <FieldRows recordType="tms.booking" appliesTo={{}} values={values} onChange={setValues} />
    </SaveForm>
  );
};
