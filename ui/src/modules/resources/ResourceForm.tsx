import type { Resource } from '~/lib/api.ts';
import { useMutation } from '@tanstack/react-query';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconCategory,
  IconCircleCheck,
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
  toAmountInput,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { AmountWithCurrency, useDefaultCurrency } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { TagsField } from '~/components/TagsField.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import { items, optional, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { isPerson, oneOf, RESOURCE_STATUSES, RESOURCE_TYPES } from '~/lib/options.ts';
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

const ResourceFields = ({
  type,
  name,
  resource,
}: {
  type: string;
  name?: string;
  resource?: Resource;
}) => {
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
        <FormInput
          icon={IconUsers}
          label={t('Seats')}
          name="capacity"
          max={1000}
          defaultValue={resource?.capacity ?? undefined}
          type="number"
          min={1}
        />
      )}
      {(type === 'vehicle' || type === 'driver') && (
        <FormInput
          icon={IconId}
          label={t('License')}
          name="license"
          defaultValue={resource?.license ?? undefined}
        />
      )}
      {isPerson(type) && (
        <>
          <TagsField
            icon={IconSparkles}
            label={t('Skills')}
            name="skills"
            defaultValue={resource?.skills ?? undefined}
          />
          <TagsField
            icon={IconLanguage}
            label={t('Languages')}
            name="languages"
            defaultValue={resource?.languages ?? undefined}
          />
        </>
      )}
    </>
  );
};

export const ResourceNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const [values, setValues] = useState<Record<string, TDataValue>>({});

  const create = useMutation(
    orpc.resources.create.mutationOptions(
      useAfterChange([orpc.resources.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) =>
        create.mutate({ ...fieldsOf(form), userId: optional(form, 'userId'), values })
      }
      error={create.error}
      pending={create.isPending}
      submit={t('Create resource')}
      onCancel={onCancel}
    >
      <ResourceInputs />
      <FieldRows recordType="tms.resource" appliesTo={{}} values={values} onChange={setValues} />
    </SaveForm>
  );
};

const ResourceInputs = ({ resource }: { resource?: Resource }) => {
  const { t } = useTranslation('tms');
  const fallback = useDefaultCurrency();
  const nameOf = useMemberName();
  const [member, setMember] = useState<string | null>(resource?.userId ?? null);
  const [type, setType] = useState<string>(resource?.type ?? 'guide');
  const person = isPerson(type);
  const rates = useAccess().can('tms.cost.view');

  return (
    <>
      <input type="hidden" name="userId" value={person ? (member ?? '') : ''} />
      <FormGroup title={t('Basic information')}>
        <FormSelect
          icon={IconCategory}
          label={t('Type')}
          name="type"
          options={RESOURCE_TYPES}
          defaultValue={resource?.type ?? 'guide'}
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
        <ResourceFields
          type={type}
          resource={resource}
          name={member && member !== resource?.userId ? nameOf(member) : resource?.name}
        />
        {resource && (
          <FormSelect
            name="status"
            label={t('Status')}
            icon={IconCircleCheck}
            options={RESOURCE_STATUSES}
            defaultValue={resource.status}
            required
          />
        )}
      </FormGroup>
      {rates && (
        <FormGroup title={t('Rates')}>
          <AmountWithCurrency
            name="costRate"
            label={t('Day rate')}
            currency={resource ? (resource.currency ?? undefined) : fallback}
            defaultValue={
              resource && resource.costRate !== null && resource.currency
                ? toAmountInput(resource.costRate, resource.currency)
                : undefined
            }
          />
        </FormGroup>
      )}
      <MoreFields>
        <OptionalSection filled={!!resource?.notes} label={t('Notes')} icon={IconNotes}>
          <FormTextarea
            icon={IconNotes}
            label={t('Notes')}
            name="notes"
            defaultValue={resource?.notes ?? undefined}
            rows={3}
          />
        </OptionalSection>
      </MoreFields>
    </>
  );
};

export const ResourceEdit = ({ resource, done }: { resource: Resource; done: () => void }) => {
  const rates = useAccess().can('tms.cost.view');

  const update = useMutation(
    orpc.resources.update.mutationOptions(useAfterChange([orpc.resources.key()], done)),
  );

  return (
    <SaveForm
      save={(form) => {
        const { costRate, currency, capacity, skills, languages, license, ...base } =
          fieldsOf(form);

        update.mutate({
          id: resource.id,
          ...base,
          status: oneOf(RESOURCE_STATUSES, text(form, 'status')),
          userId: optional(form, 'userId'),
          ...(base.type === 'vehicle' && { capacity }),
          ...((base.type === 'driver' || base.type === 'vehicle') && { license }),
          ...(isPerson(base.type) && { skills, languages }),
          ...(rates && { costRate, currency }),
        });
      }}
      onCancel={done}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
    >
      <ResourceInputs resource={resource} />
    </SaveForm>
  );
};
