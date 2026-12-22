import { IconBed, IconCalendar, IconCoins, IconTag, IconUsers } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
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

const RuleLimits = ({ tourId }: { tourId: string }) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <OptionalSection
        label={t('Limit by date, departure, group or channel')}
        icon={IconCalendar}
        hasValues={(box) =>
          hasFieldValue(
            box,
            ({ name, value }) =>
              !(name === 'channelId' && value === OFFICE) &&
              !(name === 'departureId' && value === EVERY_DEPARTURE),
          )
        }
      >
        <DeparturePicker
          name="departureId"
          filter={{ tourId }}
          none={{ value: EVERY_DEPARTURE, label: t('Every departure') }}
        />
        <FormDate icon={IconCalendar} label={t('Starts from')} name="validFrom" />
        <FormDate icon={IconCalendar} label={t('Starts until')} name="validUntil" />
        <FormInput
          icon={IconUsers}
          label={t('Group of')}
          name="minPassengers"
          type="number"
          min={1}
          hint={t('Applies from this many passengers.')}
        />
        <ChannelSelect label={t('Channel')} none={t('Every channel')} />
      </OptionalSection>
    </MoreFields>
  );
};

const RuleFields = ({ tour }: { tour: Tour }) => {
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
            defaultValue="adult"
          />
        )}
        <FormInput
          icon={IconCoins}
          label={perGroup ? t('Group price') : t('Price')}
          hint={perGroup ? t('One price for the whole group, whatever its passengers.') : undefined}
          name="amount"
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
          type="number"
          step="any"
          min={0}
          hint={t('Extra per passenger in a room alone.')}
          placeholder={tour.currency}
        />
        <FormInput icon={IconTag} label={t('Label')} name="label" />
      </FormGroup>
      <RuleLimits tourId={tour.id} />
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
