import { CalendarDays, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge } from '../ui/badge.tsx';
import { ButtonLink } from '../ui/button.tsx';

export interface KeptBooking {
  number: string;
  tourName: string;
  startsOn: string;
  cancelled: boolean;
}

/**
 * The account page signed out: the bookings made in this browser, which open with the keys its
 * checkout cookie keeps, and the way to sign in or create an account.
 */
export const GuestAccount = ({
  language,
  bookings,
}: {
  language: string;
  bookings: KeptBooking[];
}) => {
  const { t } = useTranslation();
  const back = new URLSearchParams({ next: `/${language}/account` });

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-8 px-4 py-16 sm:px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
          <UserRound aria-hidden className="size-7" />
        </span>
        <h1 className="font-display text-3xl font-semibold">{t('Your account')}</h1>
        <p className="text-muted">
          {t(
            'Sign in to see all your bookings, pay for them and add the ones you made as a guest.',
          )}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <ButtonLink to={`/${language}/sign-in?${back}`} variant="primary">
            {t('Sign in')}
          </ButtonLink>
          <ButtonLink to={`/${language}/sign-up?${back}`} variant="outline">
            {t('Create an account')}
          </ButtonLink>
        </div>
      </div>
      {bookings.length > 0 && (
        <section aria-labelledby="kept-heading" className="flex w-full flex-col gap-3">
          <h2 id="kept-heading" className="font-display text-xl font-semibold">
            {t('Bookings in this browser')}
          </h2>
          <ul className="flex flex-col gap-2">
            {bookings.map((booking) => (
              <li key={booking.number}>
                <Link
                  to={`/${language}/bookings/${encodeURIComponent(booking.number)}`}
                  className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-4 hover:bg-sunken"
                >
                  <CalendarDays aria-hidden className="size-5 shrink-0 text-brand-ink" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{booking.tourName}</span>
                    <span className="text-sm text-muted">
                      {booking.startsOn} · {booking.number}
                    </span>
                  </span>
                  {booking.cancelled && <Badge tone="danger">{t('Cancelled')}</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
