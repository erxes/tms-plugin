import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Channel } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  kind: oneOf(BOOKING_CHANNELS, text(form, 'kind')),
  commissionPercent: Number(text(form, 'commissionPercent') || 0),
  notes: text(form, 'notes'),
});

const ChannelFields = ({ channel }: { channel?: Channel }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput label={t('Name')} name="name" required defaultValue={channel?.name} />
      <FormSelect
        label={t('Kind')}
        name="kind"
        options={BOOKING_CHANNELS}
        defaultValue={channel?.kind ?? 'api'}
      />
      <FormInput
        label={t('Commission %')}
        name="commissionPercent"
        type="number"
        step="0.01"
        min={0}
        max={100}
        defaultValue={channel?.commissionPercent ?? 0}
      />
      <FormTextarea label={t('Notes')} name="notes" rows={2} defaultValue={channel?.notes} />
    </>
  );
};

export const ChannelNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.channels.key()]);

  const create = useMutation(
    orpc.channels.create.mutationOptions({
      ...after,
      onSuccess: (saved) => {
        after.onSuccess();
        onCreated(saved.id);
      },
    }),
  );

  return (
    <SaveForm
      save={(form) => create.mutate(fieldsOf(form))}
      error={create.error}
      pending={create.isPending}
      submit={t('Create channel')}
      onCancel={onCancel}
    >
      <ChannelFields />
    </SaveForm>
  );
};

export const ChannelForm = ({ channel }: { channel: Channel }) => {
  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: channel.id, ...fieldsOf(form) })}
      error={update.error}
      pending={update.isPending}
    >
      <ChannelFields channel={channel} />
    </SaveForm>
  );
};
