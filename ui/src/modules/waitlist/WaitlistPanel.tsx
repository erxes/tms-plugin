import { RecordDetails } from '~/components/RecordDetails.tsx';
import {
  IconCalendar,
  IconCalendarEvent,
  IconCircleCheck,
  IconHash,
  IconHourglass,
  IconMail,
  IconMap,
  IconNotes,
  IconPhone,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordDraftProps, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, PanelTitle, RecordLink } from '~/components/Panel.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { int, text } from '~/lib/form.ts';
import { dateTime, day, isoDay } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useForgetForm, usePanelForm } from '~/lib/panelForm.ts';
import { DEPARTURE, WAITLIST } from '~/lib/records.ts';
import { channelOf, ChannelSelect } from '@/channels/ChannelSelect.tsx';
import { useChannel } from '@/channels/useChannel.ts';
import { orpc } from '~/orpc.ts';
import { ConvertForm, useEntryItems, WAITLIST_KEYS } from './EntryForms.tsx';

type Entry = Outputs['waitlist']['get'];

const useEntry = (id: string) => useQuery(orpc.waitlist.get.queryOptions({ input: { id } }));

export const WaitlistTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useEntry(contentId)}
    title={(entry) => [entry.customerName, entry.departureCode].filter(Boolean).join(' · ')}
    status={(entry) => entry.status}
  />
);

const EntryBody = ({ entry }: { entry: Entry }) => {
  const { t } = useTranslation('tms');
  const { form, close } = usePanelForm(WAITLIST, entry.id);

  if (form === 'book') {
    return (
      <PanelSection title={t('Book the offer')}>
        <ConvertForm entry={entry} onClose={close} />
      </PanelSection>
    );
  }

  return (
    <RecordDetails title={t('Waitlist')}>
      <Field label="Traveller" icon={IconUser}>
        <ContactName kind="customer" id={entry.customerId} name={entry.customerName} />
      </Field>
      <Field label="Departure" icon={IconCalendarEvent}>
        <RecordLink contentType={DEPARTURE} contentId={entry.departureId}>
          {`${entry.departureCode} · ${day(entry.startDate)}`}
        </RecordLink>
      </Field>
      <Field label="Tour" icon={IconMap}>
        {entry.tourName}
      </Field>
      <Field label="Seats" icon={IconUsers}>
        {entry.seats}
      </Field>
      <Field label="Place" icon={IconHash}>
        {entry.position}
      </Field>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={entry.status} />
      </Field>
      {entry.status === 'offered' && entry.offerExpiresAt && (
        <Field label="Offer until" icon={IconHourglass}>
          {dateTime(entry.offerExpiresAt)}
        </Field>
      )}
      <Field label="Note" icon={IconNotes}>
        {entry.note}
      </Field>
      <Field label="Joined" icon={IconCalendar}>
        {dateTime(entry.createdAt)}
      </Field>
    </RecordDetails>
  );
};

export const WaitlistDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useEntry(contentId)}>{(entry) => <EntryBody entry={entry} />}</Loaded>
);

const Menu = ({ entry }: { entry: Entry }) => {
  const { open } = usePanelForm(WAITLIST, entry.id);

  useForgetForm(WAITLIST, entry.id);

  return <MoreMenu items={useEntryItems(entry, () => open('book'))} />;
};

export const WaitlistActions = ({ contentId }: TRecordSlotProps) => {
  const entry = useEntry(contentId).data;

  return entry ? <Menu entry={entry} /> : null;
};

/**
 * Puts a traveller in line for a full departure: the one it was opened from, or one picked. The
 * contact finds the customer, or makes one.
 */
export const WaitlistNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const departureId = typeof defaults.departureId === 'string' ? defaults.departureId : undefined;

  const add = useMutation(
    orpc.waitlist.add.mutationOptions(
      useAfterChange(WAITLIST_KEYS, (entry: { id: string }) => onCreated(entry.id)),
    ),
  );

  const save = (form: FormData) =>
    add.mutate({
      channelId: channelOf(form),
      departureId: departureId ?? text(form, 'departureId'),
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail'),
      seats: int(form, 'seats') || 1,
      note: text(form, 'note'),
    });

  return (
    <SaveForm
      save={save}
      error={add.error}
      pending={add.isPending}
      submit={t('Add to waitlist')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Departure details')}>
        {!departureId && (
          <DeparturePicker
            name="departureId"
            required
            filter={{ status: 'open', from: isoDay(0), channelId: channel ?? undefined }}
            nameOf={(row) => `${row.code} · ${t('{{seats}} free', { seats: row.availableSeats })}`}
          />
        )}
        <FormInput
          label={t('Seats')}
          icon={IconUsers}
          name="seats"
          type="number"
          min={1}
          max={500}
          defaultValue={1}
        />
        <ChannelSelect label={t('Channel')} none={t('Our own')} defaultValue={channel} />
        <p className="px-2 text-sm text-muted-foreground">
          {t(
            'On a website’s channel, the traveller books the offered seats there. On our own, the office books them.',
          )}
        </p>
      </FormGroup>
      <FormGroup title={t('Contact')}>
        <FormInput
          label={t('Traveller')}
          icon={IconUser}
          name="contactName"
          placeholder={t('Customer name')}
          required
        />
        <FormInput label={t('Phone')} icon={IconPhone} name="contactPhone" type="tel" />
        <FormInput label={t('Email')} icon={IconMail} name="contactEmail" type="email" />
        <FormTextarea label={t('Note')} icon={IconNotes} name="note" rows={2} />
      </FormGroup>
    </SaveForm>
  );
};
