import { useMutation, useQuery } from '@tanstack/react-query';
import { memberQueries } from '@erxes/core-contract/client';
import { IconUserCircle } from '@tabler/icons-react';
import { PanelFormRow, SelectMember, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import { list, optionalInt, text } from '../lib/form.ts';
import { toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, RESOURCE_STATUSES, RESOURCE_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { useMemberName } from './ResourceFacts.tsx';

const fieldsOf = (form: FormData) => {
  const currency = text(form, 'currency').toUpperCase() || null;
  const rate = text(form, 'costRate');

  return {
    type: oneOf(RESOURCE_TYPES, text(form, 'type')),
    name: text(form, 'name'),
    status: oneOf(RESOURCE_STATUSES, text(form, 'status')),
    capacity: optionalInt(form, 'capacity'),
    skills: list(form, 'skills'),
    languages: list(form, 'languages'),
    license: text(form, 'license'),
    currency,
    costRate: rate ? toMinor(rate, currency ?? '') : null,
    notes: text(form, 'notes'),
  };
};

const ResourceFields = ({ name, currency }: { name?: string; currency?: string }) => {
  const { t } = useTranslation('tms');
  const rates = useAccess().can('tms.cost.view');

  return (
    <>
      <FormInput label={t('Name')} name="name" required defaultValue={name} />
      <FormSelect label={t('Type')} name="type" options={RESOURCE_TYPES} defaultValue="guide" />
      <FormSelect
        label={t('Status')}
        name="status"
        options={RESOURCE_STATUSES}
        defaultValue="active"
      />
      <FormInput label={t('Seats (vehicles)')} name="capacity" type="number" min={1} />
      <FormInput label={t('License')} name="license" />
      <FormInput label={t('Skills, separated by commas')} name="skills" />
      <FormInput label={t('Languages, separated by commas')} name="languages" />
      {rates && (
        <FormInput label={t('Day rate')} name="costRate" type="number" step="any" min={0} />
      )}
      <CurrencyInput label={t('Currency')} name="currency" defaultValue={currency ?? ''} />
      <FormTextarea label={t('Notes')} name="notes" rows={3} />
    </>
  );
};

export const ResourceNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;
  const nameOf = useMemberName();
  const [member, setMember] = useState<string | null>(null);

  const create = useMutation(
    orpc.resources.create.mutationOptions(
      useAfterChange([orpc.resources.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate({ ...fieldsOf(form), userId: member })}
      error={create.error}
      pending={create.isPending}
      submit={t('Create resource')}
      onCancel={onCancel}
    >
      <PanelFormRow
        label={t('Team member')}
        icon={IconUserCircle}
        hint={t('A guide, driver or staff member on the team. Leave it empty for a freelancer.')}
      >
        <SelectMember.Field
          value={member}
          onValueChange={setMember}
          members={memberQueries}
          noneLabel={t('Not on the team')}
        />
      </PanelFormRow>
      <ResourceFields
        key={`${member ?? ''}|${currency ?? ''}`}
        name={member ? nameOf(member) : undefined}
        currency={currency}
      />
    </SaveForm>
  );
};
