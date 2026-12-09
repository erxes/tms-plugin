import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { data, Link } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { myBooking, payMine } from '../account/booking.server.ts';
import { BookingSummary } from '../account/BookingDetail.tsx';
import { PaymentHistory, Receipts } from '../account/BookingPayments.tsx';
import { BookingRequests } from '../account/BookingRequests.tsx';
import { PayOptions } from '../checkout/PayOptions.tsx';
import { useWhilePaying } from '../checkout/useWhilePaying.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Itinerary } from '../tours/Itinerary.tsx';
import { EmptyState } from '../ui/states.tsx';
import type { Route } from './+types/accountBooking';

/** One of the signed-in traveller's bookings; another's is not found, as no booking at all is. */
export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const url = new URL(request.url);

  const signIn = signInFirst(visit, language, url.pathname);

  if (signIn) return signIn;

  try {
    const page = await myBooking(visit, params.number, language);

    if (!page)
      return data({ site: visit.site, language, page: null, returned: false }, { status: 404 });

    return { site: visit.site, language, page, returned: url.searchParams.has('returned') };
  } catch (error) {
    return endedOr(error, visit, language, url.pathname);
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);

  const signIn = signInFirst(visit, language, new URL(request.url).pathname);

  if (signIn) return signIn;

  return payMine(visit, request, params.number, language);
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Your booking', noindex: true });

export default function AccountBooking({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { page, language, returned } = loaderData;
  const due = page !== null && page.booking.toPay > 0 && page.booking.status !== 'cancelled';

  useWhilePaying(due && (page.booking.payment === 'pending' || returned));

  const back = (
    <Link
      to={`/${language}/account`}
      className="flex items-center gap-1 text-sm font-medium text-brand-ink"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {t('My bookings')}
    </Link>
  );

  if (!page) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <EmptyState
          title={t('This booking isn’t in your account')}
          text={t('Check the reference, or add a booking you made as a guest from My bookings.')}
        />
      </div>
    );
  }

  const { booking, days, ways, history, receipts, cancellation } = page;
  const base = `/${language}/account/bookings/${encodeURIComponent(booking.number)}`;
  const changeable = ['pending', 'on_hold', 'confirmed'].includes(booking.status);

  return (
    <div className="flex flex-col gap-6">
      {back}
      <header className="flex flex-col gap-1">
        <p className="font-mono text-sm text-muted">{booking.number}</p>
        <h1 className="font-display text-3xl font-semibold">{booking.tourName}</h1>
      </header>
      <BookingSummary booking={booking} />
      {due && (
        <section
          aria-labelledby="pay-heading"
          className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5"
        >
          <h2 id="pay-heading" className="font-display text-xl font-semibold">
            {t('Pay')}
          </h2>
          <PayOptions booking={booking} ways={ways} />
        </section>
      )}
      <BookingRequests cancellation={cancellation} base={base} editable={changeable} />
      <PaymentHistory history={history} />
      <Receipts receipts={receipts} base={base} />
      {days.length > 0 && (
        <section aria-labelledby="days-heading" className="flex flex-col gap-3">
          <h2 id="days-heading" className="font-display text-xl font-semibold">
            {t('Day by day')}
          </h2>
          <p className="text-sm text-muted">{t('The trip as you booked it.')}</p>
          <Itinerary days={days} />
        </section>
      )}
    </div>
  );
}
