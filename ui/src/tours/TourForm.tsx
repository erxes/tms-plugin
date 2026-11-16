import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencyInput } from '../components/CurrencyInput.tsx';
import { FormInput, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Tour } from '../lib/api.ts';
import { int, list, optionalInt, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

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

const TIERS = /^\d+\s*:\s*\d+(\s*,\s*\d+\s*:\s*\d+)*$/;

export const PolicyInput = (props: ComponentProps<typeof FormInput>) => {
  const { t } = useTranslation('tms');

  return (
    <FormInput
      placeholder="30:100, 7:50"
      {...props}
      onInput={(event) => {
        const value = event.currentTarget.value.trim();

        event.currentTarget.setCustomValidity(
          value && !TIERS.test(value)
            ? t('Refunds: write days before:percent, such as 30:100, 7:50')
            : '',
        );
      }}
    />
  );
};

const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  category: text(form, 'category'),
  destination: text(form, 'destination'),
  tourType: text(form, 'tourType'),
  durationDays: int(form, 'durationDays'),
  description: text(form, 'description'),
  difficulty: text(form, 'difficulty'),
  minGroupSize: int(form, 'minGroupSize') || 1,
  maxGroupSize: optionalInt(form, 'maxGroupSize'),
  included: list(form, 'included'),
  excluded: list(form, 'excluded'),
  currency: text(form, 'currency').toUpperCase(),
  cancellationPolicy: policyOf(text(form, 'cancellationPolicy')),
});

/** The tour's own fields; the grid keeps short ones side by side. */
const TourFields = ({ tour, currency }: { tour?: Tour; currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput label={t('Name')} name="name" required defaultValue={tour?.name} />
      <FormInput label={t('Code')} name="code" required defaultValue={tour?.code} />
      <CurrencyInput
        label={t('Currency')}
        name="currency"
        required
        placeholder="MNT"
        defaultValue={tour?.currency ?? currency}
      />
      <FormInput label={t('Destination')} name="destination" defaultValue={tour?.destination} />
      <FormInput
        label={t('Days')}
        name="durationDays"
        type="number"
        min={1}
        required
        defaultValue={tour?.durationDays ?? 1}
      />
      <FormInput label={t('Category')} name="category" defaultValue={tour?.category} />
      <FormInput label={t('Type')} name="tourType" defaultValue={tour?.tourType} />
      <FormInput
        label={t('Smallest group')}
        name="minGroupSize"
        type="number"
        min={1}
        defaultValue={tour?.minGroupSize ?? 1}
      />
      <FormInput
        label={t('Largest group')}
        name="maxGroupSize"
        type="number"
        min={1}
        defaultValue={tour?.maxGroupSize ?? ''}
      />
      <FormInput label={t('Difficulty')} name="difficulty" defaultValue={tour?.difficulty} />
      <FormTextarea
        label={t('Description')}
        name="description"
        rows={4}
        defaultValue={tour?.description}
      />
      <FormInput
        label={t('Included, separated by commas')}
        name="included"
        defaultValue={tour?.included.join(', ')}
      />
      <FormInput
        label={t('Not included, separated by commas')}
        name="excluded"
        defaultValue={tour?.excluded.join(', ')}
      />
      <PolicyInput
        label={t('Refunds as days before:percent, e.g. 30:100, 7:50')}
        name="cancellationPolicy"
        defaultValue={policyText(tour?.cancellationPolicy ?? [])}
      />
    </>
  );
};

/** The tour's own fields, changed in the Detail tab and saved with Save. */
export const TourEdit = ({ tour }: { tour: Tour }) => {
  const update = useMutation(orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()])));

  return (
    <SaveForm
      save={(form) => update.mutate({ id: tour.id, ...fieldsOf(form) })}
      error={update.error}
      pending={update.isPending}
    >
      <TourFields tour={tour} />
    </SaveForm>
  );
};

/** A new tour under core's "New tour" header, in the organisation's currency. */
export const TourNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const after = useAfterChange([orpc.tours.key()]);

  const create = useMutation(
    orpc.tours.create.mutationOptions({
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
