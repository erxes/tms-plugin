import { useMutation, useQuery } from '@tanstack/react-query';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconCategory,
  IconCoins,
  IconId,
  IconLanguage,
  IconNotes,
  IconSparkles,
  IconUser,
  IconUserCircle,
  IconUsers,
} from '@tabler/icons-react';
import { PanelFormRow, SelectMember, type TRecordDraftProps, fromAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '~/components/CurrencyInput.tsx';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { useAccess } from '~/lib/access.tsx';
import { list, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { isPerson, oneOf, RESOURCE_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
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
    skills: list(form, 'skills'),
    languages: list(form, 'languages'),
    license: text(form, 'license'),
    currency,
    costRate: minorRate(rate, currency),
    notes: text(form, 'notes'),
  };
};

const ResourceFields = ({
  type,
  name,
  currency,
}: {
  type: string;
  name?: string;
  currency?: string;
}) => {
  const { t } = useTranslation('tms');
  const rates = useAccess().can('tms.cost.view');

  return (
    <>
      <FormInput icon={IconUser} label={t('Name')} name="name" required defaultValue={name} />
      {type === 'vehicle' && (
        <FormInput icon={IconUsers} label={t('Seats')} name="capacity" type="number" min={1} />
      )}
      {(type === 'vehicle' || type === 'driver') && (
        <FormInput icon={IconId} label={t('License')} name="license" />
      )}
      {isPerson(type) && (
        <>
          <FormInput
            icon={IconSparkles}
            label={t('Skills')}
            hint={t('Separate with commas.')}
            name="skills"
          />
          <FormInput
            icon={IconLanguage}
            label={t('Languages')}
            hint={t('Separate with commas.')}
            name="languages"
          />
        </>
      )}
      {rates && (
        <>
          <FormInput
            icon={IconCoins}
            label={t('Day rate')}
            name="costRate"
            type="number"
            step="any"
            min={0}
            placeholder={currency}
          />
          <CurrencyInput
            icon={IconCoins}
            label={t('Currency')}
            name="currency"
            defaultValue={currency ?? ''}
          />
        </>
      )}
      <FormTextarea icon={IconNotes} label={t('Notes')} name="notes" rows={3} />
    </>
  );
};

export const ResourceNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;
  const nameOf = useMemberName();
  const [member, setMember] = useState<string | null>(null);
  const [type, setType] = useState<string>('guide');
  const person = isPerson(type);

  const create = useMutation(
    orpc.resources.create.mutationOptions(
      useAfterChange([orpc.resources.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate({ ...fieldsOf(form), userId: person ? member : null })}
      error={create.error}
      pending={create.isPending}
      submit={t('Create resource')}
      onCancel={onCancel}
    >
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
          />
        </PanelFormRow>
      )}
      <ResourceFields
        type={type}
        key={`${member ?? ''}|${currency ?? ''}`}
        name={member ? nameOf(member) : undefined}
        currency={currency}
      />
    </SaveForm>
  );
};
