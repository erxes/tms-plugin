import { useTranslation } from 'react-i18next';

export const YesNo = ({ value }: { value: boolean }) => {
  const { t } = useTranslation('tms');

  return value ? t('Yes') : t('No');
};

/** A list cell that opens the row in the side panel. */
export const RowButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" className="text-left font-medium hover:underline" onClick={onClick}>
    {children}
  </button>
);
