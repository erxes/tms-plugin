import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';
import { IconCoins } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { useState } from 'react';
import { FormInput, FormSelect } from './Forms.tsx';

export const useDefaultCurrency = () =>
  useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency ?? undefined;

const NAMES = Object.fromEntries(CURRENCY_CODES.map((code) => [code, code]));

export const CurrencySelect = ({
  defaultValue,
  required,
  hint,
  onChange,
}: {
  defaultValue?: string | null;
  required?: boolean;
  hint?: string;
  onChange?: (code: string) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormSelect
      icon={IconCoins}
      label={t('Currency')}
      hint={hint}
      name="currency"
      options={CURRENCY_CODES}
      names={NAMES}
      defaultValue={defaultValue ?? undefined}
      required={required}
      onChange={onChange}
    />
  );
};

/** A budget, rate or threshold needs a currency only when an amount is entered. */
export const AmountWithCurrency = ({
  name,
  label,
  currency,
  hint,
  currencyRequired = false,
  defaultValue,
}: {
  name: string;
  label: string;
  currency?: string;
  hint?: string;
  currencyRequired?: boolean;
  defaultValue?: string;
}) => {
  const [entered, setEntered] = useState(!!defaultValue);

  return (
    <>
      <FormInput
        label={label}
        name={name}
        icon={IconCoins}
        type="number"
        defaultValue={defaultValue}
        min={0}
        step="any"
        hint={hint}
        onChange={(event) => setEntered(event.target.value !== '')}
      />
      <CurrencySelect defaultValue={currency} required={currencyRequired || entered} />
    </>
  );
};
