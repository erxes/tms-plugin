import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { isCurrency } from '../lib/format.ts';
import { FormInput } from './Forms.tsx';

/** A currency field the browser refuses to submit unless it holds an ISO 4217 code. */
export const CurrencyInput = (props: ComponentProps<typeof FormInput>) => {
  const { t } = useTranslation('tms');

  return (
    <FormInput
      maxLength={3}
      autoCapitalize="characters"
      {...props}
      onInput={(event) => {
        const code = event.currentTarget.value.trim().toUpperCase();

        event.currentTarget.setCustomValidity(
          code && !isCurrency(code) ? t('Use an ISO 4217 code such as MNT or USD') : '',
        );
      }}
    />
  );
};
