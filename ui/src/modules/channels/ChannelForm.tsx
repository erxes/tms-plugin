import { IconCategory, IconNotes, IconPercentage, IconShare } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TDataValue, TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { choiceOf, NEW_PORTAL, PortalChoiceField } from './PortalChoiceField.tsx';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  kind: oneOf(BOOKING_CHANNELS, text(form, 'kind')),
  commissionPercent: Number(text(form, 'commissionPercent') || 0),
  notes: text(form, 'notes'),
});

const ChannelFields = ({ onName }: { onName: (name: string) => void }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconShare}
        label={t('Name')}
        name="name"
        placeholder={t('e.g. Gobi Trails website')}
        required
        onChange={(event) => onName(event.target.value)}
      />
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
    </>
  );
};

export const ChannelNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [name, setName] = useState('');
  const [portal, setPortal] = useState(NEW_PORTAL);
  const [values, setValues] = useState<Record<string, TDataValue>>({});

  const create = useMutation(
    orpc.channels.create.mutationOptions(
      useAfterChange([orpc.channels.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => {
        const fields = fieldsOf(form);

        create.mutate({ ...fields, portal: choiceOf(portal, fields.name), values });
      }}
      error={create.error}
      pending={create.isPending}
      submit={t('Create channel')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Basic information')}>
        <ChannelFields onName={setName} />
      </FormGroup>
      <FieldRows recordType="tms.channel" appliesTo={{}} values={values} onChange={setValues} />
      <FormGroup title={t('Portal')}>
        <PortalChoiceField
          value={portal}
          onChange={setPortal}
          channelName={name.trim()}
          allowNone
        />
      </FormGroup>
      <MoreFields>
        <OptionalSection label={t('Notes')} icon={IconNotes}>
          <FormTextarea icon={IconNotes} label={t('Notes')} name="notes" rows={2} />
        </OptionalSection>
      </MoreFields>
    </SaveForm>
  );
};
