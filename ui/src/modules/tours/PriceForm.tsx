import { departureOf, type Rule, hasLimits } from './price.ts';
import { IconBed, IconCalendar, IconCoins, IconTag, IconUsers } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { toAmountInput, fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormDate } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { DeparturePicker } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { channelOf, ChannelSelect, OFFICE } from '@/channels/ChannelSelect.tsx';
import type { Tour } from '~/lib/api.ts';
import { hasFieldValue, int, optional, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, PASSENGER_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { useDraftTour } from './draftTour.ts';

const EVERY_DEPARTURE = 'all';

const fieldsOf = (form: FormData, currency: string) => {
  const departureId = text(form, 'departureId');

  return {
    departureId: departureId === EVERY_DEPARTURE ? null : departureId || null,
    channelId: channelOf(form),
    passengerType: oneOf(PASSENGER_TYPES, text(form, 'passengerType')),
    amount: fromAmountInput(text(form, 'amount'), currency),
    singleSupplement: fromAmountInput(text(form, 'singleSupplement') || '0', currency),
    minPassengers: int(form, 'minPassengers') || 1,
    validFrom: optional(form, 'validFrom'),
    validUntil: optional(form, 'validUntil'),
    label: text(form, 'label'),
  };
};

const RuleLimits = ({ tourId, rule }: { tourId: string; rule?: Rule }) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <OptionalSection
        label={t('Limit by date, departure, group or channel')}
        icon={IconCalendar}
        filled={!!rule && hasLimits(rule)}
        hasValues={(box) =>
          hasFieldValue(
            box,
            ({ name, value }) =>
              !(name === 'minPassengers' && value === '1') &&
              !(name === 'channelId' && value === OFFICE) &&
              !(name === 'departureId' && value === EVERY_DEPARTURE),
          )
        }
      >
        <DeparturePicker
          name="departureId"
          filter={{ tourId }}
          defaultValue={
            rule?.departureId ? { id: rule.departureId, name: departureOf(rule) } : null
          }
          none={{ value: EVERY_DEPARTURE, label: t('Every departure') }}
        />
        <FormDate
          icon={IconCalendar}
          label={t('Starts from')}
          name="validFrom"
          defaultValue={rule?.validFrom ?? undefined}
        />
        <FormDate
          icon={IconCalendar}
          label={t('Starts until')}
          name="validUntil"
          defaultValue={rule?.validUntil ?? undefined}
        />
        <FormInput
          icon={IconUsers}
          label={t('Group of')}
          name="minPassengers"
          max={10000}
          defaultValue={rule?.minPassengers ?? undefined}
          type="number"
          min={1}
          hint={t('Applies from this many passengers.')}
        />
        <ChannelSelect
          defaultValue={rule?.channelId}
          label={t('Channel')}
          none={t('Every channel')}
        />
      </OptionalSection>
    </MoreFields>
  );
};

const RuleFields = ({ tour, rule }: { tour: Tour; rule?: Rule }) => {
  const { t } = useTranslation('tms');

  const perGroup = tour.pricingMode === 'per_group';

  return (
    <>
      <FormGroup title={t('Pricing')}>
        {perGroup ? (
          <input type="hidden" name="passengerType" value="adult" />
        ) : (
          <FormSelect
            icon={IconUsers}
            label={t('Passenger')}
            name="passengerType"
            options={PASSENGER_TYPES}
            defaultValue={rule?.passengerType ?? 'adult'}
          />
        )}
        <FormInput
          icon={IconCoins}
          label={perGroup ? t('Group price') : t('Price')}
          hint={perGroup ? t('One price for the whole group, whatever its passengers.') : undefined}
          name="amount"
          defaultValue={rule ? toAmountInput(rule.amount, tour.currency) : undefined}
          type="number"
          step="any"
          min={0}
          required
          placeholder={tour.currency}
        />
        <FormInput
          icon={IconBed}
          label={t('Single room')}
          name="singleSupplement"
          defaultValue={rule ? toAmountInput(rule.singleSupplement, tour.currency) : undefined}
          type="number"
          step="any"
          min={0}
          hint={t('Extra per passenger in a room alone.')}
          placeholder={tour.currency}
        />
        <FormInput
          icon={IconTag}
          label={t('Label')}
          name="label"
          defaultValue={rule?.label}
          maxLength={200}
        />
      </FormGroup>
      <RuleLimits tourId={tour.id} rule={rule} />
    </>
  );
};

const NewRule = ({
  tour,
  onCreated,
  onCancel,
}: { tour: Tour } & Omit<TRecordDraftProps, 'defaults'>) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.prices.create.mutationOptions(
      useAfterChange([orpc.prices.key(), orpc.tours.publishCheck.key()], (saved: { id: string }) =>
        onCreated(saved.id),
      ),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate({ tourId: tour.id, ...fieldsOf(form, tour.currency) })}
      error={create.error}
      lockWhileSaving
      pending={create.isPending}
      submit={t('Add price')}
      onCancel={onCancel}
    >
      <RuleFields tour={tour} />
    </SaveForm>
  );
};

/** The side panel's form for a tour's new price, opened with the tour's id. */
export const PriceNew = ({ defaults, ...draft }: TRecordDraftProps) => (
  <Loaded query={useDraftTour(defaults)}>{(tour) => <NewRule tour={tour} {...draft} />}</Loaded>
);

export const PriceEdit = ({ tour, rule, done }: { tour: Tour; rule: Rule; done: () => void }) => {
  const update = useMutation(
    orpc.prices.update.mutationOptions(
      useAfterChange([orpc.prices.key(), orpc.tours.publishCheck.key()], done),
    ),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: rule.id, ...fieldsOf(form, tour.currency) })}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
      onCancel={done}
    >
      <RuleFields tour={tour} rule={rule} />
    </SaveForm>
  );
};
