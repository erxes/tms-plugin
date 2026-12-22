import { useMutation, useQuery } from '@tanstack/react-query';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconCategory,
  IconId,
  IconLanguage,
  IconNotes,
  IconSparkles,
  IconUser,
  IconUserCircle,
  IconUsers,
} from '@tabler/icons-react';
import {
  PanelFormRow,
  SelectMember,
  type TDataValue,
  type TRecordDraftProps,
  fromAmountInput,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { AmountWithCurrency } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { TagsField } from '~/components/TagsField.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import { items, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { isPerson, oneOf, RESOURCE_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { FieldRows } from '@/fields/FieldRows.tsx';
import { useMemberName } from './ResourceFacts.tsx';

const minorRate = (rate: string, currency: string | null) => {
  if (!rate) return null;

  return currency ? fromAmountInput(rate, currency) : Number(rate);
};

const fieldsOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase() || null;
  const rate = text(form, 'costRate');

  return {
    type: oneOf(RESOURCE_TYPES, text(form, 'type')),
    name: text(form, 'name'),
    capacity: optionalInt(form, 'capacity'),
    skills: items(form, 'skills'),
    languages: items(form, 'languages'),
    license: text(form, 'license'),
    currency,
    costRate: minorRate(rate, currency),
    notes: text(form, 'notes'),
  };
};

const ResourceFields = ({ type, name }: { type: string; name?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        key={name}
        icon={IconUser}
        label={t('Name')}
        name="name"
        placeholder={isPerson(type) ? t('Full name') : undefined}
        required
        defaultValue={name}
      />
      {type === 'vehicle' && (
        <FormInput icon={IconUsers} label={t('Seats')} name="capacity" type="number" min={1} />
      )}
      {(type === 'vehicle' || type === 'driver') && (
        <FormInput icon={IconId} label={t('License')} name="license" />
      )}
      {isPerson(type) && (
        <>
          <TagsField icon={IconSparkles} label={t('Skills')} name="skills" />
          <TagsField icon={IconLanguage} label={t('Languages')} name="languages" />
        </>
      )}
    </>
  );
};

export const ResourceNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;
  const nameOf = useMemberName();
  const [member, setMember] = useState<string | null>(null);
  const [type, setType] = useState<string>('guide');
  const [values, setValues] = useState<Record<string, TDataValue>>({});
  const person = isPerson(type);
  const rates = useAccess().can('tms.cost.view');

  const create = useMutation(
    orpc.resources.create.mutationOptions(
      useAfterChange([orpc.resources.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate({ ...fieldsOf(form), userId: person ? member : null, values })}
      error={create.error}
      pending={create.isPending}
      submit={t('Create resource')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Basic information')}>
        <FormSelect
          icon={IconCategory}
          label={t('Type')}
          name="type"
          options={RESOURCE_TYPES}
          defaultValue="guide"
          required
          onChange={setType}
        />
        {person && (
          <PanelFormRow
            label={t('Team member')}
            icon={IconUserCircle}
            hint={t('Empty for a freelancer.')}
          >
            <SelectMember.Field
              value={member}
              onValueChange={setMember}
              members={memberQueries}
              noneLabel={t('Not on the team')}
              placeholder={t('Pick a member')}
            />
          </PanelFormRow>
        )}
        <ResourceFields type={type} name={member ? nameOf(member) : undefined} />
      </FormGroup>
      {rates && (
        <FormGroup title={t('Rates')}>
          <AmountWithCurrency name="costRate" label={t('Day rate')} currency={currency} />
        </FormGroup>
      )}
      <MoreFields>
        <OptionalSection label={t('Notes')} icon={IconNotes}>
          <FormTextarea icon={IconNotes} label={t('Notes')} name="notes" rows={3} />
        </OptionalSection>
      </MoreFields>
      <FieldRows recordType="tms.resource" appliesTo={{}} values={values} onChange={setValues} />
    </SaveForm>
  );
};
