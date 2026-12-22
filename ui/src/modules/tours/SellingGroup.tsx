import {
  IconCalendarRepeat,
  IconPlaneArrival,
  IconReceipt2,
  IconUsers,
  IconUsersGroup,
} from '@tabler/icons-react';
import { oneOf } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import type { Tour } from '~/lib/api.ts';
import { optionalNumber, text } from '~/lib/form.ts';
import { PRICING_MODES, TOUR_MARKETS, TOUR_SCHEDULINGS } from '~/lib/options.ts';

export const sellingFieldsOf = (form: FormData) => ({
  scheduling: oneOf(TOUR_SCHEDULINGS, text(form, 'scheduling')) ?? undefined,
  pricingMode: oneOf(PRICING_MODES, text(form, 'pricingMode')) ?? undefined,
  market: oneOf(TOUR_MARKETS, text(form, 'market')),
  currency: text(form, 'currency').toUpperCase(),
  maxGroupSize: optionalNumber(form, 'maxGroupSize'),
});

/** How it runs, is priced and sold, and how many travel. */
export const SellingGroup = ({ tour, currency }: { tour?: Tour; currency?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <FormGroup title={t('Selling')}>
      <FormSelect
        label={t('Runs')}
        icon={IconCalendarRepeat}
        name="scheduling"
        options={TOUR_SCHEDULINGS}
        defaultValue={tour?.scheduling ?? 'scheduled'}
        required
        hint={(runs) => (runs === 'on_request' ? t('Agree dates with each customer.') : undefined)}
      />
      <FormSelect
        label={t('Pricing')}
        icon={IconReceipt2}
        name="pricingMode"
        options={PRICING_MODES}
        defaultValue={tour?.pricingMode ?? 'per_person'}
        required
        hint={(pricing) =>
          pricing === 'on_request' ? t('Quote a price for each enquiry.') : undefined
        }
      />
      <FormSelect
        label={t('Market')}
        icon={IconPlaneArrival}
        name="market"
        options={TOUR_MARKETS}
        defaultValue={tour?.market ?? undefined}
        placeholder={t('Needed to publish')}
      />
      <CurrencySelect required defaultValue={tour?.currency ?? currency} />
      {tour && (
        <FormInput
          label={t('Min group')}
          icon={IconUsersGroup}
          name="minGroupSize"
          type="number"
          min={1}
          max={10_000}
          defaultValue={tour.minGroupSize}
        />
      )}
      <FormInput
        label={t('Max group')}
        icon={IconUsers}
        name="maxGroupSize"
        type="number"
        min={1}
        max={10_000}
        placeholder={t('No limit')}
        defaultValue={tour?.maxGroupSize ?? ''}
      />
    </FormGroup>
  );
};
