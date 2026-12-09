import { CalendarDays, Clock, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TourCard as Card } from '../catalogue.server.ts';
import { languageFrom } from '../languages.ts';
import { Badge } from '../ui/badge.tsx';
import { Picture } from '../ui/picture.tsx';
import { Availability } from './Availability.tsx';
import { PriceTag } from './PriceTag.tsx';

/** A tour in a list: its picture, where and how long, its next dates and the price it starts at. */
export const TourCard = ({ tour, eager = false }: { tour: Card; eager?: boolean }) => {
  const { t, i18n } = useTranslation();
  const language = languageFrom(i18n.language);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-raised shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg has-focus-visible:ring-3 has-focus-visible:ring-brand-ink">
      <div className="relative aspect-4/3 overflow-hidden bg-sunken">
        <Picture
          src={tour.picture}
          alt=""
          eager={eager}
          className="transition duration-500 group-hover:scale-105"
        />
        {tour.category && (
          <span className="absolute top-3 left-3">
            <Badge tone="neutral">{tour.category}</Badge>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        {tour.destinations.length > 0 && (
          <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-brand-ink uppercase">
            <MapPin aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{tour.destinations.join(' · ')}</span>
          </p>
        )}
        <h3 className="font-display text-xl leading-snug font-semibold">
          <Link
            to={`/${language}/tours/${tour.id}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {tour.name}
          </Link>
        </h3>
        {tour.summary && <p className="line-clamp-2 text-sm text-muted">{tour.summary}</p>}
        <ul className="mt-auto flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted">
          <li className="flex items-center gap-1.5">
            <Clock aria-hidden className="size-4" />
            {t('{{count}} days', { count: tour.durationDays })}
          </li>
          {tour.next && (
            <li className="flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-4" />
              <span className="sr-only">{t('Next departure')}:</span> {tour.next.dates}
            </li>
          )}
        </ul>
        <div className="flex items-end justify-between gap-3 border-t border-line pt-4">
          <PriceTag price={tour.price} />
          <Availability tour={tour} />
        </div>
      </div>
    </article>
  );
};
