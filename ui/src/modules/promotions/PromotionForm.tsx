import { ChannelField } from '@/channels/ChannelScope.tsx';
import { channelOf } from '@/channels/ChannelSelect.tsx';
import {
  IconCalendar,
  IconCoins,
  IconPercentage,
  IconTag,
  IconTicket,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormInput, FormSelect } from '~/components/Forms.tsx';
import { TourPicker } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { optional, optionalInt, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export const PROMOTION_KINDS = ['percent', 'amount'] as const;

/** An amount the member typed in `currency`, in minor units; empty is none. */
const amountOf = (form: FormData, name: string, currency: string | null) => {
  const typed = text(form, name);

  return typed && currency ? fromAmountInput(typed, currency) : null;
};

const termsOf = (form: FormData) => {
  const kind = oneOf(PROMOTION_KINDS, text(form, 'kind'));
  const currency = optional(form, 'currency');

  return {
    code: text(form, 'code'),
    channelId: channelOf(form),
    name: text(form, 'name'),
    kind,
    percent: kind === 'percent' ? optionalInt(form, 'percent') : null,
    amount: kind === 'amount' ? amountOf(form, 'amount', currency) : null,
    currency,
    validFrom: optional(form, 'validFrom'),
    validUntil: optional(form, 'validUntil'),
    usageLimit: optionalInt(form, 'usageLimit'),
    perCustomerLimit: optionalInt(form, 'perCustomerLimit'),
    minSubtotal: amountOf(form, 'minSubtotal', currency),
    tourId: optional(form, 'tourId'),
  };
};

/** What the code takes off, and the currency its amounts are in. */
const DiscountFields = ({ currency }: { currency: string | undefined }) => {
  const { t } = useTranslation('tms');
  const [kind, setKind] = useState<string>('percent');

  return (
    <>
      <FormSelect
        label={t('Takes off')}
        icon={IconPercentage}
        name="kind"
        options={PROMOTION_KINDS}
        names={{ percent: t('A percent'), amount: t('An amount') }}
        defaultValue={kind}
        onChange={setKind}
        required
      />
      {kind === 'percent' ? (
        <FormInput
          label={t('Percent')}
          icon={IconPercentage}
          name="percent"
          type="number"
          min={1}
          max={100}
          required
        />
      ) : (
        <FormInput
          label={t('Amount')}
          icon={IconCoins}
          name="amount"
          type="number"
          step="any"
          min={0}
          required
        />
      )}
      <CurrencySelect
        key={currency}
        defaultValue={currency}
        required={kind === 'amount'}
        hint={t('The bookings’ currency; an amount off and a minimum booking are in it.')}
      />
      <FormInput
        label={t('Minimum booking')}
        icon={IconCoins}
        name="minSubtotal"
        type="number"
        step="any"
        min={0}
        hint={t('Before the code, after any discount.')}
      />
    </>
  );
};

/** When, for which tour and how often the code may be used. */
const LimitFields = () => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormDate label={t('Valid from')} icon={IconCalendar} name="validFrom" />
      <FormDate label={t('Valid until')} icon={IconCalendar} name="validUntil" />
      <TourPicker
        name="tourId"
        hint={t('Leave empty for every tour.')}
        none={{ value: '', label: t('Every tour') }}
      />
      <FormInput
        label={t('Bookings in all')}
        icon={IconUsers}
        name="usageLimit"
        type="number"
        min={1}
        hint={t('Leave empty for no limit.')}
      />
      <FormInput
        label={t('Bookings per traveller')}
        icon={IconUser}
        name="perCustomerLimit"
        type="number"
        min={1}
        hint={t('Leave empty for no limit.')}
      />
    </>
  );
};

/** The side panel's form for a new promo code. */
export const PromotionNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const create = useMutation(
    orpc.promotions.create.mutationOptions(
      useAfterChange([orpc.promotions.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate(termsOf(form))}
      error={create.error}
      pending={create.isPending}
      submit={t('Create promo code')}
      onCancel={onCancel}
    >
      <FormInput
        label={t('Code')}
        icon={IconTicket}
        name="code"
        required
        maxLength={40}
        pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,39}"
        hint={t('3 to 40 letters, digits, - or _. Travellers type it in any case.')}
      />
      <ChannelField />
      <FormInput label={t('Name')} icon={IconTag} name="name" />
      <DiscountFields currency={settings.data?.defaultCurrency ?? undefined} />
      <LimitFields />
    </SaveForm>
  );
};
