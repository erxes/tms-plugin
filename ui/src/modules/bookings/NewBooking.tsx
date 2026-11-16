import {
  IconBed,
  IconBuildingStore,
  IconCalendarEvent,
  IconMail,
  IconNotes,
  IconPercentage,
  IconPhone,
  IconPlus,
  IconTrash,
  IconUser,
  IconUsers,
  IconUserStar,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormSelect, FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { channelOf, ChannelSelect, useChannelsOf } from '@/channels/ChannelSelect.tsx';
import { checked, optionalNumber, text } from '~/lib/form.ts';
import { isoDay } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf, PASSENGER_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const passengerOf = (form: FormData, index: number) => ({
  firstName: text(form, `firstName-${index}`),
  lastName: text(form, `lastName-${index}`),
  passengerType: oneOf(PASSENGER_TYPES, text(form, `passengerType-${index}`)),
  singleRoom: checked(form, `singleRoom-${index}`),
});

const PassengerRow = ({
  id,
  number,
  onRemove,
}: {
  id: number;
  number: number;
  onRemove?: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Passenger {{n}}', { n: number })}>
      <FormInput label={t('First name')} icon={IconUser} name={`firstName-${id}`} required />
      <FormInput label={t('Last name')} icon={IconUser} name={`lastName-${id}`} />
      <FormSelect
        label={t('Type')}
        icon={IconUsers}
        name={`passengerType-${id}`}
        options={PASSENGER_TYPES}
        defaultValue="adult"
      />
      <FormCheck label={t('Single room')} icon={IconBed} name={`singleRoom-${id}`} />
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

const DeparturePicker = () => {
  const { t } = useTranslation('tms');

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { status: 'open', from: isoDay(0), limit: 200 } }),
  );

  const rows = (departures.data?.items ?? []).filter((row) => row.availableSeats > 0);

  if (departures.isPending) return null;

  return (
    <FormSelect
      label={t('Departure')}
      icon={IconCalendarEvent}
      name="departureId"
      required
      defaultValue={rows[0]?.id}
      options={rows.map((row) => row.id)}
      names={Object.fromEntries(
        rows.map((row) => [
          row.id,
          `${row.code} · ${t('{{seats}} free', { seats: row.availableSeats })}`,
        ]),
      )}
    />
  );
};

const ContactFields = () => {
  const { t } = useTranslation('tms');
  const [channel, setChannel] = useState<string>('direct');
  const listed = useChannelsOf(channel);

  return (
    <>
      <FormInput label={t('Contact')} icon={IconUser} name="contactName" required />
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
  const [rows, setRows] = useState([0]);
  const departureId = typeof defaults.departureId === 'string' ? defaults.departureId : undefined;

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
      passengers: rows.map((id) => passengerOf(form, id)),
    });

  return (
    <SaveForm
      save={save}
      error={create.error}
      pending={create.isPending}
      submit={t('Create booking')}
      onCancel={onCancel}
    >
      {!departureId && <DeparturePicker />}
      <ContactFields />
      {rows.map((id, index) => (
        <PassengerRow
          key={id}
          id={id}
          number={index + 1}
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
      <FormTextarea label={t('Notes')} icon={IconNotes} name="notes" rows={2} />
    </SaveForm>
  );
};
