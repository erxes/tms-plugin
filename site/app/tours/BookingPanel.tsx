import { CalendarDays, Mail, Phone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PriceView, TourDetail } from '../catalogue.server.ts';
import type { PublicSite } from '../context.ts';
import { Badge } from '../ui/badge.tsx';
import { buttonClass, ButtonLink } from '../ui/button.tsx';
import { PriceTag } from './PriceTag.tsx';

/** The next dates on sale and their seats, or why there are none. */
const NextDates = ({
  next,
  scheduling,
}: {
  next: { id: string; dates: string; seats: number; soldOut: boolean } | null;
  scheduling: 'scheduled' | 'on_request';
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-start gap-3 rounded-xl bg-sunken p-4 text-sm">
      <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" />
      {next ? (
        <p>
          <span className="block font-semibold">{t('Next departure')}</span>
          {next.dates}
          {next.soldOut ? (
            <span className="mt-1 block">
              <Badge tone="danger">{t('Fully booked')}</Badge>
            </span>
          ) : (
            <span className="block text-muted">
              {t('{{count}} seats left', { count: next.seats })}
            </span>
          )}
        </p>
      ) : (
        <p>
          {scheduling === 'on_request'
            ? t('This tour runs on dates you agree with the company.')
            : t('No dates are on sale right now.')}
        </p>
      )}
    </div>
  );
};

/** How to book with the company itself: its phone and email, when the site list gives them. */
const Direct = ({ site, title }: { site: PublicSite; title: string }) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-5">
      <p className="text-sm font-semibold">{title}</p>
      {site.phone || site.email ? (
        <>
          <p className="text-sm text-muted">{t('To book, contact us:')}</p>
          {site.phone && (
            <a
              href={`tel:${site.phone.replaceAll(' ', '')}`}
              className={buttonClass({ variant: 'primary', wrap: true, className: 'w-full' })}
            >
              <Phone aria-hidden className="size-4" />
              {site.phone}
            </a>
          )}
          {site.email && (
            <a
              href={`mailto:${site.email}`}
              className={buttonClass({ variant: 'outline', wrap: true, className: 'w-full' })}
            >
              <Mail aria-hidden className="size-4" />
              <span className="truncate">{site.email}</span>
            </a>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">{t('Check back soon to book this tour online.')}</p>
      )}
    </div>
  );
};

/** The deposit that secures a booking, and when the rest falls due. */
const DepositTerms = ({
  deposit,
  className = 'text-sm text-muted',
}: {
  deposit: NonNullable<TourDetail['deposit']>;
  className?: string;
}) => {
  const { t } = useTranslation();

  return (
    <p className={className}>
      {deposit.percent === null
        ? t('A deposit of {{amount}} per traveller secures a booking.', {
            amount: deposit.perTraveller,
          })
        : t('A deposit of {{percent}}% of the total secures a booking.', {
            percent: deposit.percent,
          })}{' '}
      {deposit.balanceDaysBefore > 0 &&
        t('The rest is due {{count}} days before the start.', {
          count: deposit.balanceDaysBefore,
        })}
    </p>
  );
};

/**
 * Beside the tour: the price it starts at, its next dates, and how to book it: online from the
 * next date or any other on sale, or with the company itself when the site takes no bookings.
 */
export const BookingPanel = ({
  site,
  price,
  next,
  scheduling,
  deposit,
  bookPath,
  enquiryPath,
}: {
  site: PublicSite;
  price: PriceView;
  next: { id: string; dates: string; seats: number; soldOut: boolean } | null;
  scheduling: 'scheduled' | 'on_request';
  deposit: TourDetail['deposit'];
  bookPath: string | null;
  enquiryPath: string | null;
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-line bg-raised p-6 shadow-sm">
      <PriceTag price={price} large />
      {price.kind === 'request' && (
        <p className="text-sm text-muted">
          {t('The price depends on your dates and group: the company confirms it.')}
        </p>
      )}
      <NextDates next={next} scheduling={scheduling} />
      {deposit && <DepositTerms deposit={deposit} />}
      {bookPath ? (
        <div className="flex flex-col gap-2 border-t border-line pt-5">
          {next && !next.soldOut && (
            <ButtonLink
              to={`${bookPath}${next.id}`}
              variant="accent"
              size="lg"
              wrap
              className="w-full"
            >
              {t('Book the next date')}
            </ButtonLink>
          )}
          <a
            href="#dates"
            className={buttonClass({ variant: 'outline', wrap: true, className: 'w-full' })}
          >
            {t('See every date')}
          </a>
        </div>
      ) : !enquiryPath ? (
        <Direct
          site={site}
          title={price.kind === 'request' ? t('Ask for a price') : t('Book with the company')}
        />
      ) : null}
      {enquiryPath && (
        <ButtonLink to={enquiryPath} variant="primary" size="lg" wrap className="w-full">
          {t('Enquire about this tour')}
        </ButtonLink>
      )}
    </div>
  );
};
