import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Resource } from '../lib/api.ts';
import { list, optionalInt, text } from '../lib/form.ts';
import { toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, RESOURCE_STATUSES, RESOURCE_TYPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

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

const ResourceFields = ({ resource, currency }: { resource?: Resource; currency?: string }) => {
  const { t } = useTranslation('tms');

  const rate =
    resource?.costRate != null && resource.currency
      ? toMajor(resource.costRate, resource.currency)
      : '';

  return (
    <>
      <FormInput label={t('Name')} name="name" required defaultValue={resource?.name} />
      <FormSelect
        label={t('Type')}
        name="type"
        options={RESOURCE_TYPES}
        defaultValue={resource?.type ?? 'guide'}
      />
      <FormSelect
        label={t('Status')}
        name="status"
        options={RESOURCE_STATUSES}
        defaultValue={resource?.status ?? 'active'}
      />
      <FormInput
        label={t('Seats (vehicles)')}
        name="capacity"
        type="number"
        min={1}
        defaultValue={resource?.capacity ?? ''}
      />
      <FormInput label={t('License')} name="license" defaultValue={resource?.license} />
      <FormInput
        label={t('Skills, separated by commas')}
        name="skills"
        defaultValue={resource?.skills.join(', ')}
      />
      <FormInput
        label={t('Languages, separated by commas')}
        name="languages"
        defaultValue={resource?.languages.join(', ')}
      />
      <FormInput
        label={t('Day rate')}
        name="costRate"
        type="number"
        step="any"
        min={0}
        defaultValue={rate}
      />
      <CurrencyInput
        label={t('Currency')}
        name="currency"
        defaultValue={(resource ? resource.currency : currency) ?? ''}
      />
      <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={resource?.notes} />
    </>
  );
};

export const ResourceNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.resources.key()]);
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;

  const create = useMutation(
    orpc.resources.create.mutationOptions({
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
      submit={t('Create resource')}
      onCancel={onCancel}
    >
      <ResourceFields key={currency} currency={currency} />
    </SaveForm>
  );
};

export const ResourceForm = ({ resource }: { resource: Resource }) => {
  const update = useMutation(
    orpc.resources.update.mutationOptions(useAfterChange([orpc.resources.key()])),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: resource.id, ...fieldsOf(form) })}
      error={update.error}
      pending={update.isPending}
    >
      <ResourceFields resource={resource} />
    </SaveForm>
  );
};
