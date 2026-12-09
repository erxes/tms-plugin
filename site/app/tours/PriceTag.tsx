import { useTranslation } from 'react-i18next';
import type { PriceView } from '../catalogue.server.ts';

/**
 * The price as TMS gives it: from an amount for each person or for the whole group, never one
 * mistaken for the other; "on request" for a tour priced that way; nothing made up otherwise.
 */
export const PriceTag = ({ price, large = false }: { price: PriceView; large?: boolean }) => {
  const { t } = useTranslation();

  if (price.kind === 'request') {
    return <p className="text-sm font-medium text-ink">{t('Price available on request')}</p>;
  }

  if (price.kind === 'none') {
    return <p className="text-sm text-muted">{t('Price to be confirmed')}</p>;
  }

  return (
    <p className="flex flex-col leading-tight">
      <span className="text-xs text-muted">{t('From')}</span>
      <span className={`font-semibold text-ink ${large ? 'font-display text-3xl' : 'text-lg'}`}>
        {price.amount}
      </span>
      <span className="text-xs text-muted">
        {price.per === 'group' ? t('for the whole group') : t('per person')}
      </span>
    </p>
  );
};
