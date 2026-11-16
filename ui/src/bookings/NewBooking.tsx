import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormCheck, FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { channelOf, ChannelSelect } from '../channels/ChannelSelect.tsx';
import { checked, optionalNumber, text } from '../lib/form.ts';
import { day, isoDay } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf, PASSENGER_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

const passengerOf = (form: FormData, index: number) => ({
  firstName: text(form, `firstName-${index}`),
  lastName: text(form, `lastName-${index}`),
  phone: text(form, `phone-${index}`),
  email: text(form, `email-${index}`),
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
    <PanelSection title={t('Passenger {{n}}', { n: number })} nested>
      <FormInput label={t('First name')} name={`firstName-${id}`} required />
      <FormInput label={t('Last name')} name={`lastName-${id}`} />
      <FormInput label={t('Phone')} name={`phone-${id}`} type="tel" />
      <FormInput label={t('Email')} name={`email-${id}`} type="email" />
      <FormSelect
        label={t('Type')}
        name={`passengerType-${id}`}
        options={PASSENGER_TYPES}
        defaultValue="adult"
      />
      <FormCheck label={t('Single room')} name={`singleRoom-${id}`} />
      {onRemove && (
        <div>
          <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
            <IconTrash />
            {t('Remove passenger')}
          </Button>
        </div>
      )}
    </PanelSection>
  );
};

const DeparturePicker = () => {
  const { t } = useTranslation('tms');

  const departures = useQuery(
    orpc.departures.list.queryOptions({ input: { status: 'open', from: isoDay(0), limit: 200 } }),
  );

  const rows = departures.data ?? [];

  return (
    <FormSelect
      label={t('Departure')}
      name="departureId"
      required
      options={rows.map((row) => row.id)}
      names={Object.fromEntries(
        rows.map((row) => [
          row.id,
          `${row.code} · ${day(row.startDate)} · ${t('{{seats}} free', { seats: row.availableSeats })}`,
        ]),
      )}
    />
  );
};

const ContactFields = () => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput label={t('Contact name')} name="contactName" required />
      <FormInput label={t('Phone')} name="contactPhone" type="tel" />
      <FormInput label={t('Email')} name="contactEmail" type="email" />
      <FormSelect
        label={t('Channel')}
        name="channel"
        options={BOOKING_CHANNELS}
        defaultValue="direct"
      />
      <ChannelSelect label={t('Sold through')} none={t('The office')} />
      <FormInput label={t('Agent')} name="agentName" />
      <FormInput
        label={t('Agent commission %')}
        name="commissionPercent"
        type="number"
        step="any"
        min={0}
        max={100}
      />
    </>
  );
};

/** A booking on an open departure, under core's "New booking" header. It holds its seats until confirmed. */
export const BookingNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [rows, setRows] = useState([0]);
  const after = useAfterChange([orpc.bookings.key(), orpc.departures.key()]);
  const departureId = typeof defaults.departureId === 'string' ? defaults.departureId : undefined;

  const create = useMutation(
    orpc.bookings.create.mutationOptions({
      ...after,
      onSuccess: (booking) => {
        after.onSuccess();
        onCreated(booking.id);
      },
    }),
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
      <FormTextarea label={t('Notes')} name="notes" rows={2} />
    </SaveForm>
  );
};
