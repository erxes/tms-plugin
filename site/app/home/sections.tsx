import { ArrowRight, CalendarDays, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DepartureView } from '../catalogue.server.ts';
import type { Language } from '../languages.ts';
import type { Route } from '../routes/+types/home';
import { PriceTag } from '../tours/PriceTag.tsx';
import { TourCard } from '../tours/TourCard.tsx';
import { Badge } from '../ui/badge.tsx';
import { EmptyState, ErrorState } from '../ui/states.tsx';

// The home page's lists: its sections, the featured tours and the next departures.

export const Section = ({
  id,
  title,
  lead,
  more,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  more?: { to: string; label: string };
  children: ReactNode;
}) => (
  <section aria-labelledby={id} className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="flex max-w-2xl flex-col gap-2">
        <h2 id={id} className="font-display text-3xl font-semibold sm:text-4xl">
          {title}
        </h2>
        {lead && <p className="text-muted">{lead}</p>}
      </div>
      {more && (
        <Link
          to={more.to}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-ink hover:underline"
        >
          {more.label}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
    </div>
    {children}
  </section>
);

export const DepartureRow = ({
  departure,
  language,
}: {
  departure: DepartureView;
  language: Language;
}) => {
  const { t } = useTranslation();

  return (
    <li className="relative flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5 transition hover:shadow-md has-focus-visible:ring-3 has-focus-visible:ring-brand-ink sm:flex-row sm:items-center">
      <div className="flex shrink-0 items-center gap-3 sm:w-64">
        <span className="flex size-12 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
          <CalendarDays aria-hidden className="size-5" />
        </span>
        <span className="text-sm font-semibold">{departure.dates}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Link
          to={`/${language}/tours/${departure.tourId}`}
          className="font-display text-lg font-semibold after:absolute after:inset-0 focus-visible:outline-none"
        >
          {departure.tourName}
        </Link>
        <span className="flex items-center gap-1.5 text-sm text-muted">
          <Users aria-hidden className="size-4" />
          {departure.state === 'full' ? (
            <Badge tone="danger">{t('Fully booked')}</Badge>
          ) : (
            t('{{count}} seats left', { count: departure.seats })
          )}
        </span>
      </div>
      <PriceTag price={departure.price} />
    </li>
  );
};

export const Featured = ({ tours }: { tours: Route.ComponentProps['loaderData']['featured'] }) => {
  const { t } = useTranslation();

  if (tours === null) {
    return <ErrorState title={t('The tours could not load')} text={t('Try again in a moment.')} />;
  }

  return tours.length ? (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {tours.map((tour, index) => (
        <li key={tour.id}>
          <TourCard tour={tour} eager={index === 0} />
        </li>
      ))}
    </ul>
  ) : (
    <EmptyState title={t('No tours on sale yet')} text={t('New tours will appear here.')} />
  );
};
