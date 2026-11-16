import { IconCoins } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { FormSelect } from './Forms.tsx';

const NAMES = Object.fromEntries(CURRENCY_CODES.map((code) => [code, code]));

export const CurrencySelect = ({
  defaultValue,
  required,
  onChange,
}: {
  defaultValue?: string | null;
  required?: boolean;
  onChange?: (code: string) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <FormSelect
      icon={IconCoins}
      label={t('Currency')}
      name="currency"
      options={CURRENCY_CODES}
      names={NAMES}
      defaultValue={defaultValue ?? undefined}
      required={required}
      onChange={onChange}
    />
  );
};
