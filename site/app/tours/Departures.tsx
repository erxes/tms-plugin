import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DepartureView } from '../catalogue.server.ts';
import { Badge } from '../ui/badge.tsx';
import { ButtonLink } from '../ui/button.tsx';
import { PriceTag } from './PriceTag.tsx';

const STATE = {
  available: { tone: 'success', label: 'Seats available' },
  full: { tone: 'danger', label: 'Fully booked' },
  closed: { tone: 'neutral', label: 'Sales closed' },
} as const;

/**
 * The tour's dates: on sale with their seats and price, fully booked, or with their sales closed.
 * A date on sale books from here when the site takes bookings; the seats and prices are TMS's.
 */
export const Departures = ({
  departures,
  bookPath,
}: {
  departures: DepartureView[];
  bookPath: string | null;
}) => {
  const { t } = useTranslation();

  return (
    <ul className="flex flex-col gap-3">
      {departures.map((departure) => {
        const state = STATE[departure.state];
        const selling = departure.state === 'available';

        return (
          <li
            key={departure.id}
            className={`flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center ${
              selling ? 'border-line bg-raised' : 'border-line bg-sunken text-muted'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <CalendarDays aria-hidden className="size-5 shrink-0 text-brand-ink" />
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-semibold text-ink">{departure.dates}</span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={state.tone}>{t(state.label)}</Badge>
                  {selling && t('{{count}} seats left', { count: departure.seats })}
                </span>
              </div>
            </div>
            {departure.state !== 'closed' && <PriceTag price={departure.price} />}
            {selling && bookPath && (
              <ButtonLink
                to={`${bookPath}${departure.id}`}
                variant="accent"
                aria-label={t('Book {{dates}}', { dates: departure.dates })}
              >
                {t('Book')}
              </ButtonLink>
            )}
          </li>
        );
      })}
    </ul>
  );
};
