import { IconArrowsExchange } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { text } from '~/lib/form.ts';
import { FormInput } from './Forms.tsx';

export const rateInput = (form: FormData, from: string, to: string) => ({
  exchangeRate: text(form, 'exchangeRate') ? Number(text(form, 'exchangeRate')) : undefined,
  rateFromCurrency: from,
  rateToCurrency: to,
});

export const RateField = ({
  from,
  to,
  rate,
}: {
  from: string;
  to: string;
  rate?: number | null;
}) => {
  const { t } = useTranslation('tms');

  return from === to ? null : (
    <FormInput
      key={from}
      icon={IconArrowsExchange}
      label={t('Rate ({{to}} per 1 {{from}})', { to, from })}
      name="exchangeRate"
      type="number"
      step="any"
      min={0.00000001}
      max={1_000_000}
      defaultValue={rate ?? undefined}
      required
    />
  );
};
