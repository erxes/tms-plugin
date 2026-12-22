import { Field } from '~/components/Panel.tsx';
import type { Picked } from '~/components/PickerField.tsx';
import type { Promotion } from './PromotionPanel.tsx';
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
import { toAmountInput, fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { AmountWithCurrency } from '~/components/CurrencySelect.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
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
interface Initial {
  promotion?: Promotion;
  tour?: Picked;
}

const DiscountFields = ({ currency, promotion }: Initial & { currency?: string }) => {
  const { t } = useTranslation('tms');
  const [kind, setKind] = useState<string>(promotion?.kind ?? 'percent');
  const names = { percent: t('A percent'), amount: t('An amount') };

  const amount = (value?: number | null) =>
    value != null && currency ? toAmountInput(value, currency) : undefined;

  return (
    <>
      {promotion?.uses ? (
        <Field label="Takes off" icon={IconPercentage}>
          <input type="hidden" name="kind" value={promotion.kind} />
          {names[promotion.kind]}
        </Field>
      ) : (
        <FormSelect
          label={t('Takes off')}
          icon={IconPercentage}
          name="kind"
          options={PROMOTION_KINDS}
          names={names}
          defaultValue={kind}
          onChange={setKind}
          required
        />
      )}
      {kind === 'percent' ? (
        <FormInput
          label={t('Percent')}
          icon={IconPercentage}
          key="percent"
          name="percent"
          defaultValue={promotion?.percent ?? undefined}
          placeholder="1–100%"
          type="number"
          min={1}
          max={100}
          required
        />
      ) : (
        <FormInput
          label={t('Amount')}
          icon={IconCoins}
          key="amount"
          name="amount"
          defaultValue={amount(promotion?.amount)}
          type="number"
          step="any"
          min={0}
          required
        />
      )}
      <AmountWithCurrency
        name="minSubtotal"
        defaultValue={amount(promotion?.minSubtotal)}
        label={t('Minimum booking')}
        currency={currency}
        currencyRequired={kind === 'amount'}
        hint={t('Before the code, after any discount.')}
      />
    </>
  );
};

/** When, for which tour and how often the code may be used. */
const LimitFields = ({ promotion, tour }: Initial) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormDate
        label={t('Valid from')}
        icon={IconCalendar}
        name="validFrom"
        defaultValue={promotion?.validFrom ?? undefined}
      />
      <FormDate
        label={t('Valid until')}
        icon={IconCalendar}
        name="validUntil"
        defaultValue={promotion?.validUntil ?? undefined}
      />
      <TourPicker name="tourId" defaultValue={tour} none={{ value: '', label: t('Every tour') }} />
      <FormInput
        label={t('Bookings in all')}
        icon={IconUsers}
        name="usageLimit"
        defaultValue={promotion?.usageLimit ?? undefined}
        max={1_000_000}
        type="number"
        min={1}
        placeholder={t('No limit')}
      />
      <FormInput
        label={t('Bookings per traveller')}
        icon={IconUser}
        name="perCustomerLimit"
        defaultValue={promotion?.perCustomerLimit ?? undefined}
        max={1000}
        type="number"
        min={1}
        placeholder={t('No limit')}
      />
    </>
  );
};

const PromotionFields = ({ promotion, tour, currency }: Initial & { currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormGroup title={t('Basic information')}>
        <FormInput
          label={t('Code')}
          icon={IconTicket}
          name="code"
          defaultValue={promotion?.code}
          readOnly={!!promotion?.uses}
          placeholder="SPRING10"
          required
          maxLength={40}
          pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,39}"
          hint={
            promotion?.uses
              ? t('A used promo code keeps its code and kind')
              : t('3 to 40 letters, digits, - or _. Travellers type it in any case.')
          }
        />
        <ChannelField channelId={promotion?.channelId} />
        <FormInput
          label={t('Name')}
          icon={IconTag}
          name="name"
          maxLength={200}
          defaultValue={promotion?.name ?? undefined}
        />
      </FormGroup>
      <FormGroup title={t('Discount')}>
        <DiscountFields promotion={promotion} currency={currency} />
      </FormGroup>
      <MoreFields>
        <OptionalSection
          label={t('Dates, tours and usage limits')}
          icon={IconCalendar}
          filled={
            !!(
              promotion?.validFrom ||
              promotion?.validUntil ||
              promotion?.tourId ||
              promotion?.usageLimit ||
              promotion?.perCustomerLimit
            )
          }
        >
          <LimitFields promotion={promotion} tour={tour} />
        </OptionalSection>
      </MoreFields>
    </>
  );
};

export const PromotionEdit = ({
  promotion,
  tour,
  done,
}: {
  promotion: Promotion;
  tour?: Picked;
  done: () => void;
}) => {
  const update = useMutation(
    orpc.promotions.update.mutationOptions(useAfterChange([orpc.promotions.key()], done)),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: promotion.id, ...termsOf(form) })}
      pending={update.isPending}
      error={update.error}
      onCancel={done}
      lockWhileSaving
    >
      <PromotionFields
        promotion={promotion}
        tour={tour}
        currency={promotion.currency ?? undefined}
      />
    </SaveForm>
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
      <PromotionFields currency={settings.data?.defaultCurrency ?? undefined} />
    </SaveForm>
  );
};
