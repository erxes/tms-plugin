import { useTranslation } from 'react-i18next';
import type { QuoteLine, QuoteView } from './views.server.ts';

const TYPE_NAMES = {
  adult: 'Adults',
  child: 'Children',
  infant: 'Infants',
  group: 'The whole group',
} as const;

const lineName = (line: QuoteLine, t: (words: string) => string) => {
  if (line.kind === 'single') return t('Single room supplement');

  return line.label ?? t(TYPE_NAMES[line.passengerType]);
};

/**
 * TMS's price, line by line, with its total in the tour's currency. The page adds nothing up:
 * every amount is the one TMS quoted.
 */
export const PriceSummary = ({ quote, heading }: { quote: QuoteView; heading?: string }) => {
  const { t } = useTranslation();

  return (
    <section aria-label={heading ?? t('Price')} className="flex flex-col gap-3">
      {heading && <h2 className="font-display text-lg font-semibold">{heading}</h2>}
      <dl className="flex flex-col gap-2 text-sm">
        {quote.lines.map((line) => (
          <div key={`${line.kind}-${line.passengerType}`} className="flex justify-between gap-4">
            <dt className="min-w-0 text-muted">
              {lineName(line, t)}
              {!quote.perGroup || line.kind === 'single' ? (
                <span className="block text-xs">
                  {line.quantity} × {line.unit}
                </span>
              ) : null}
            </dt>
            <dd className="shrink-0 font-medium text-ink tabular-nums">{line.amount}</dd>
          </div>
        ))}
        {quote.discount && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t('Discount')}</dt>
            <dd className="shrink-0 font-medium text-success tabular-nums">− {quote.discount}</dd>
          </div>
        )}
        <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-line pt-3">
          <dt className="font-semibold text-ink">
            {t('Total')}
            <span className="block text-xs font-normal text-muted">
              {quote.perGroup ? t('for the whole group') : t('for all travellers')} ·{' '}
              {quote.currency}
            </span>
          </dt>
          <dd className="shrink-0 font-display text-2xl font-semibold text-ink tabular-nums">
            {quote.totalText}
          </dd>
        </div>
      </dl>
    </section>
  );
};
