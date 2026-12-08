import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendar,
  IconLetterCase,
  IconMapPin,
  IconNotes,
  IconUsers,
} from '@tabler/icons-react';
import type { TDataValue, TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';
import { int, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { ImageField, ImageForm, imageIdsOf } from './ImageField.tsx';
import { FieldRows } from '@/fields/FieldRows.tsx';

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  imageIds: imageIdsOf(form, 'imageIds'),
  durationDays: int(form, 'durationDays'),
  currency: text(form, 'currency').toUpperCase(),
  destination: text(form, 'destination'),
  maxGroupSize: optionalInt(form, 'maxGroupSize'),
  description: text(form, 'description'),
});

const TourFields = ({ currency }: { currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput label={t('Name')} icon={IconLetterCase} name="name" required />
      <FormInput
        label={t('Days')}
        icon={IconCalendar}
        name="durationDays"
        type="number"
        min={1}
        required
        defaultValue={1}
      />
      <CurrencySelect required defaultValue={currency} />
      <FormInput label={t('Destination')} icon={IconMapPin} name="destination" />
      <FormInput
        label={t('Max group')}
        icon={IconUsers}
        name="maxGroupSize"
        type="number"
        min={1}
      />
      <FormTextarea label={t('Description')} icon={IconNotes} name="description" rows={4} />
    </>
  );
};

/** A new tour under core's "New tour" header, in the organisation's currency. */
export const TourNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const [values, setValues] = useState<Record<string, TDataValue>>({});

  const create = useMutation(
    orpc.tours.create.mutationOptions(
      useAfterChange([orpc.tours.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <ImageForm
      save={(form) => create.mutate({ ...fieldsOf(form), values })}
      error={create.error}
      pending={create.isPending}
      submit={t('Create tour')}
      onCancel={onCancel}
    >
      <TourFields currency={settings.data?.defaultCurrency ?? undefined} />
      <ImageField name="imageIds" label={t('Tour images')} limit={20} thumbnail />
      <FieldRows recordType="tms.tour" appliesTo={{}} values={values} onChange={setValues} />
    </ImageForm>
  );
};
