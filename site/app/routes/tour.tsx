import { useTranslation } from 'react-i18next';
import { data } from 'react-router';
import { attempt, departureOf, detailOf, tourOf } from '../catalogue.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { BookingPanel } from '../tours/BookingPanel.tsx';
import { TourBody } from '../tours/TourBody.tsx';
import { MARKET_NAMES } from '../tours/Filters.tsx';
import { Badge } from '../ui/badge.tsx';
import { Breadcrumbs } from '../ui/breadcrumbs.tsx';
import { ButtonLink } from '../ui/button.tsx';
import { Gallery } from '../ui/gallery.tsx';
import { ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/tour';

export const loader = async ({ context, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const id = params.id ?? '';

  const [tour, departures, settings] = await Promise.all([
    tourOf(visit, id, language),
    attempt(visit, 'the departures', () =>
      visit.tms.departures.list({ tourId: id, closed: true, language, limit: 60 }),
    ),
    attempt(visit, 'the settings', () => visit.tms.site()),
  ]);

  if (tour === null)
    return data({ site: visit.site, language, state: 'missing' as const }, { status: 404 });

  if (tour === undefined)
    return data({ site: visit.site, language, state: 'failed' as const }, { status: 503 });

  return {
    site: visit.site,
    language,
    state: 'shown' as const,
    tour: detailOf(tour, language),
    departures: departures?.items.map((departure) => departureOf(departure, language)) ?? null,
    // Booked here only when the site takes bookings and the tour has prices to book at.
    bookPath:
      settings?.booksOnline && tour.pricingMode !== 'on_request' ? `/${language}/book/` : null,
    enquiryPath:
      !visit.site.preview && settings?.takesEnquiries && tour.enquiryEligible
        ? `/${language}/tours/${encodeURIComponent(id)}/enquiry`
        : null,
  };
};

export const meta = ({ loaderData, location }: Route.MetaArgs) => {
  if (loaderData?.state !== 'shown') {
    return pageMeta(loaderData, location.pathname, { heading: 'Page not found', noindex: true });
  }

  const { tour } = loaderData;

  return pageMeta(loaderData, location.pathname, {
    title: tour.seoTitle || tour.name,
    description: tour.seoDescription || tour.summary,
    image: tour.photos[0]?.url ?? tour.picture,
    type: 'article',
  });
};

export default function Tour({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { site, language } = loaderData;

  if (loaderData.state !== 'shown') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-24 sm:px-6">
        {loaderData.state === 'missing' ? (
          <div className="flex flex-col items-start gap-4">
            <h1 className="font-display text-3xl font-semibold">{t('This tour is not on sale')}</h1>
            <p className="text-muted">{t('It may have ended, or the address may be wrong.')}</p>
            <ButtonLink to={`/${language}/tours`} variant="primary">
              {t('See our tours')}
            </ButtonLink>
          </div>
        ) : (
          <ErrorState title={t('The tour could not load')} text={t('Try again in a moment.')} />
        )}
      </div>
    );
  }

  const { tour, departures, bookPath, enquiryPath } = loaderData;

  return (
    <article className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Breadcrumbs
        label={t('You are here')}
        trail={[
          { label: t('Home'), to: `/${language}` },
          { label: t('Tours'), to: `/${language}/tours` },
          { label: tour.name },
        ]}
      />
      <header className="mt-5 mb-6 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {tour.market && <Badge tone="brand">{t(MARKET_NAMES[tour.market])}</Badge>}
          {tour.category && <Badge>{tour.category}</Badge>}
          <Badge tone="accent">
            {tour.scheduling === 'on_request' ? t('Dates on request') : t('Fixed dates')}
          </Badge>
        </div>
        <h1 className="font-display text-4xl leading-tight font-semibold sm:text-5xl">
          {tour.name}
        </h1>
        {tour.summary && <p className="max-w-3xl text-lg text-muted">{tour.summary}</p>}
        {!tour.translated && (
          <p className="text-sm text-muted">
            {t('Some of this tour is shown in its original language.')}
          </p>
        )}
      </header>
      <Gallery photos={tour.photos} name={tour.name} />
      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        <TourBody tour={tour} departures={departures} bookPath={bookPath} />
        {/* On a phone the price and the next dates come first, before the tour's story. */}
        <aside
          aria-label={t('Price and dates')}
          className="order-first lg:order-none lg:col-span-4"
        >
          <div className="lg:sticky lg:top-24">
            <BookingPanel
              site={site}
              price={tour.price}
              next={tour.next}
              scheduling={tour.scheduling}
              deposit={tour.deposit}
              bookPath={bookPath}
              enquiryPath={enquiryPath}
            />
          </div>
        </aside>
      </div>
    </article>
  );
}
