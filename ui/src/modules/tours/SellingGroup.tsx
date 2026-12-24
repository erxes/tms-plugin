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

const MARKET_HINTS: Record<string, string> = {
  inbound: 'Travellers come from abroad.',
  outbound: 'Travellers go abroad.',
  domestic: 'Travellers stay in their own country.',
};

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
    <FormGroup title={t('Selling')} hint={t('How customers book the tour and pay for it.')}>
      <FormSelect
        label={t('Runs')}
        icon={IconCalendarRepeat}
        name="scheduling"
        options={TOUR_SCHEDULINGS}
        defaultValue={tour?.scheduling ?? 'scheduled'}
        required
        hint={(runs) =>
          runs === 'on_request'
            ? t('Agree dates with each customer.')
            : t('On the dates you add under Departures.')
        }
      />
      <FormSelect
        label={t('Pricing')}
        icon={IconReceipt2}
        name="pricingMode"
        options={PRICING_MODES}
        defaultValue={tour?.pricingMode ?? 'per_person'}
        required
        hint={(pricing) =>
          pricing === 'on_request'
            ? t('Quote a price for each enquiry.')
            : pricing === 'per_group'
              ? t('One price for the whole group.')
              : t('Each traveller pays their own price.')
        }
      />
      <FormSelect
        label={t('Market')}
        icon={IconPlaneArrival}
        name="market"
        options={TOUR_MARKETS}
        defaultValue={tour?.market ?? undefined}
        placeholder={t('Needed to publish')}
        hint={(market) => {
          const hint = MARKET_HINTS[market];

          return hint && t(hint);
        }}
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
