import { useMutation, useQuery } from '@tanstack/react-query';
import {
  IconCalendar,
  IconCoins,
  IconLetterCase,
  IconMapPin,
  IconNotes,
  IconUsers,
} from '@tabler/icons-react';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '~/components/CurrencyInput.tsx';
import { FormInput, FormTextarea, SaveForm } from '~/components/Forms.tsx';
import { int, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** `30:100, 7:50` → refund 100% from 30 days out, 50% from 7. */
export const policyOf = (value: string) =>
  value
    .split(',')
    .map((tier) => tier.split(':').map((part) => Number.parseInt(part.trim(), 10)))
    .filter(
      (parts): parts is [number, number] => parts.length === 2 && parts.every(Number.isFinite),
    )
    .map(([daysBefore, refundPercent]) => ({ daysBefore, refundPercent }));

export const policyText = (policy: { daysBefore: number; refundPercent: number }[]) =>
  policy.map((tier) => `${tier.daysBefore}:${tier.refundPercent}`).join(', ');

export const TIERS = /^\d+\s*:\s*\d+(\s*,\s*\d+\s*:\s*\d+)*$/;

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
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
      <CurrencyInput
        label={t('Currency')}
        icon={IconCoins}
        name="currency"
        required
        defaultValue={currency}
      />
      <FormInput label={t('Destination')} icon={IconMapPin} name="destination" />
      <FormInput
        label={t('Largest group')}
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

  const create = useMutation(
    orpc.tours.create.mutationOptions(
      useAfterChange([orpc.tours.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate(fieldsOf(form))}
      error={create.error}
      pending={create.isPending}
      submit={t('Create tour')}
      onCancel={onCancel}
    >
      <TourFields
        key={settings.data?.defaultCurrency ?? 'none'}
        currency={settings.data?.defaultCurrency ?? undefined}
      />
    </SaveForm>
  );
};
