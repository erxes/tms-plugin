import { IconCategory, IconNotes, IconPercentage, IconShare } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  kind: oneOf(BOOKING_CHANNELS, text(form, 'kind')),
  commissionPercent: Number(text(form, 'commissionPercent') || 0),
  notes: text(form, 'notes'),
});

const ChannelFields = () => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput icon={IconShare} label={t('Name')} name="name" required />
      <FormSelect
        icon={IconCategory}
        label={t('Kind')}
        name="kind"
        options={BOOKING_CHANNELS}
        defaultValue="api"
        required
      />
      <FormInput
        icon={IconPercentage}
        label={t('Commission')}
        placeholder="%"
        name="commissionPercent"
        type="number"
        step="0.01"
        min={0}
        max={100}
      />
      <FormTextarea icon={IconNotes} label={t('Notes')} name="notes" rows={2} />
    </>
  );
};

export const ChannelNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.channels.create.mutationOptions(
      useAfterChange([orpc.channels.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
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
