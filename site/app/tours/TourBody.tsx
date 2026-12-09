import { Check, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DepartureView, TourDetail } from '../catalogue.server.ts';
import { Picture } from '../ui/picture.tsx';
import { ErrorState } from '../ui/states.tsx';
import { List, Paragraphs, Section } from './Content.tsx';
import { Departures } from './Departures.tsx';
import { Facts } from './Facts.tsx';
import { GoodToKnow } from './GoodToKnow.tsx';
import { Itinerary } from './Itinerary.tsx';

const Inclusions = ({ tour }: { tour: TourDetail }) => {
  const { t } = useTranslation();

  return (
    <Section id="included" title={t('What’s included')}>
      <div className="grid gap-6 md:grid-cols-2">
        {tour.included.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl bg-success-soft/40 p-5">
            <h3 className="font-semibold">{t('Included')}</h3>
            <List
              items={tour.included}
              icon={<Check aria-hidden className="size-5 text-success" />}
            />
          </div>
        )}
        {tour.excluded.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl bg-sunken p-5">
            <h3 className="font-semibold">{t('Not included')}</h3>
            <List
              items={tour.excluded}
              icon={<Minus aria-hidden className="size-5 text-muted" />}
            />
          </div>
        )}
      </div>
    </Section>
  );
};

const Dates = ({
  tour,
  departures,
  bookPath,
}: {
  tour: TourDetail;
  departures: DepartureView[] | null;
  bookPath: string | null;
}) => {
  const { t } = useTranslation();

  return (
    <Section id="dates" title={t('Dates and availability')}>
      {departures === null ? (
        <ErrorState title={t('The dates could not load')} text={t('Try again in a moment.')} />
      ) : departures.length ? (
        <Departures departures={departures} bookPath={bookPath} />
      ) : (
        <p className="rounded-2xl bg-sunken p-5 text-muted">
          {tour.scheduling === 'on_request'
            ? t(
                'This tour runs on dates you agree with the company: ask for the dates and the price.',
              )
            : t('No dates are on sale right now.')}
        </p>
      )}
    </Section>
  );
};

/** The tour's page below its pictures: what it is, day by day, what's included, dates, terms. */
export const TourBody = ({
  tour,
  departures,
  bookPath,
}: {
  tour: TourDetail;
  departures: DepartureView[] | null;
  /** Where a date books (`/mn/book/`), or null when this site takes no bookings for the tour. */
  bookPath: string | null;
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex min-w-0 flex-col gap-10 lg:col-span-8">
      <Facts tour={tour} />
      {tour.description && (
        <Section id="overview" title={t('About this tour')}>
          <Paragraphs text={tour.description} />
        </Section>
      )}
      {tour.highlights.length > 0 && (
        <Section id="highlights" title={t('Highlights')}>
          <List
            items={tour.highlights}
            icon={<Check aria-hidden className="size-5 text-success" />}
          />
        </Section>
      )}
      {tour.itinerary.length > 0 && (
        <Section id="itinerary" title={t('Day by day')}>
          {tour.itineraryCover && (
            <div className="aspect-video overflow-hidden rounded-2xl">
              <Picture src={tour.itineraryCover} alt="" sizes="(max-width: 1024px) 100vw, 66vw" />
            </div>
          )}
          <Itinerary days={tour.itinerary} photos={tour.dayPictures} />
        </Section>
      )}
      {(tour.included.length > 0 || tour.excluded.length > 0) && <Inclusions tour={tour} />}
      <Dates tour={tour} departures={departures} bookPath={bookPath} />
      <GoodToKnow tour={tour} />
    </div>
  );
};
