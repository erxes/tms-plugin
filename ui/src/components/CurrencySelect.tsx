import { IconCoins } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { FormSelect } from './Forms.tsx';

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
