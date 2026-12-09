import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/badge.tsx';
import type { TourCard } from '../catalogue.server.ts';

/** Whether the tour's next departure has seats, as TMS counts them. */
export const Availability = ({ tour }: { tour: Pick<TourCard, 'next' | 'scheduling'> }) => {
  const { t } = useTranslation();

  if (!tour.next) {
    return (
      <Badge tone="neutral">
        {tour.scheduling === 'on_request' ? t('Dates on request') : t('No dates on sale')}
      </Badge>
    );
  }

  if (tour.next.soldOut) return <Badge tone="danger">{t('Fully booked')}</Badge>;

  return tour.next.seats <= 3 ? (
    <Badge tone="warning">{t('{{count}} seats left', { count: tour.next.seats })}</Badge>
  ) : (
    <Badge tone="success">{t('Seats available')}</Badge>
  );
};
