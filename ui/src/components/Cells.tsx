import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

/** A list cell that opens the record. */
export const RowLink = ({ to, children }: { to: string; children: string }) => (
  <Link className="font-medium hover:underline" to={to}>
    {children}
  </Link>
);

export const YesNo = ({ value }: { value: boolean }) => {
  const { t } = useTranslation('tms');

  return value ? t('Yes') : t('No');
};

/** A list cell that opens the row in a sheet. */
export const RowButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" className="font-medium hover:underline" onClick={onClick}>
    {children}
  </button>
);
