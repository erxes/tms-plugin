import { ArrowLeft, KeyRound } from 'lucide-react';
import { ORPCError } from '@orpc/client';
import { useTranslation } from 'react-i18next';
import { data, Link, redirect } from 'react-router';
import { bookingPage, payAction } from '../checkout/booking.server.ts';
import { BookingProgramme } from '../checkout/BookingProgramme.tsx';
import { Confirmation } from '../checkout/Confirmation.tsx';
import { PayOptions } from '../checkout/PayOptions.tsx';
import { Steps } from '../checkout/Steps.tsx';
import { useWhilePaying } from '../checkout/useWhilePaying.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { hasContact } from '../layout/nav.ts';
import { logger } from '../../server/logger.ts';
import { pageMeta } from '../meta.ts';
import { answerOf, revalidates } from '../checkout/unanswered.ts';
import { ButtonLink } from '../ui/button.tsx';
import { ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/booking';
import { CompanyContact } from '../layout/CompanyContact.tsx';

const PRIVATE = { 'Cache-Control': 'private, no-store' };

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const base = { site: visit.site, language };
  const returned = new URL(request.url).searchParams.has('returned');

  try {
    // A signed-in traveller's own booking opens in their account, with its days.
    if (visit.customer) {
      const mine = await visit
        .guest(null)
        .me.bookings.get({ number: params.number })
        .catch((error: unknown) => {
          // Not theirs (404) is the usual answer: the browser's guest key opens it instead.
          if (!(error instanceof ORPCError && error.status === 404)) {
            logger.warn(
              { err: error, site: visit.site.id },
              'TMS did not answer for an account booking',
            );
          }

          return null;
        });

      if (mine) return redirect(`/${language}/account/bookings/${encodeURIComponent(mine.number)}`);
    }

    const page = await bookingPage(visit, request, params.number, language);

    if (!page) return data({ ...base, state: 'lost' as const }, { status: 404, headers: PRIVATE });

    return data({ ...base, state: 'shown' as const, returned, ...page }, { headers: PRIVATE });
  } catch (error) {
    logger.error({ err: error, site: visit.site.id }, 'TMS did not answer: a booking');

    return data({ ...base, state: 'failed' as const }, { status: 503, headers: PRIVATE });
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);

  return payAction(visit, request, params.number, languageOf(visit.site, params.lang));
};

/** A payment step that gets no answer says so in the page, and pressing again is safe. */
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => answerOf(serverAction);

export const shouldRevalidate = revalidates;

/** A checkout is the visitor's own: no shared cache keeps the page. */
export const headers = () => PRIVATE;

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Your booking', noindex: true });

/**
 * This browser has no working guest key. The guidance is the same for every booking number.
 */
const Lost = ({ loaderData }: { loaderData: Route.ComponentProps['loaderData'] }) => {
  const { t } = useTranslation();
  const { site, language } = loaderData;

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-4 py-20 text-center sm:px-6">
      <span className="flex size-16 items-center justify-center rounded-full bg-sunken text-muted">
        <KeyRound aria-hidden className="size-7" />
      </span>
      <h1 className="font-display text-3xl font-semibold">
        {t('This booking can’t open in this browser')}
      </h1>
      <p className="text-muted">
        {t(
          'Guest access stays in the browser where you booked. A new device, cleared browser data or revoked access can stop the booking from opening here.',
        )}
      </p>
      <p className="text-muted">
        {hasContact(site)
          ? t(
              'To recover a booking, ask the travel company’s office to verify you and issue a recovery code. Have your booking reference ready.',
            )
          : t(
              'If you already have a way to reach the travel company, ask its office to verify you and issue a recovery code. This website lists no contact details.',
            )}
      </p>
      <p className="text-muted">
        {t(
          'Sign in to the account the office verified and enter the code under My bookings. The code works only with that account.',
        )}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <ButtonLink to={`/${language}/account`} variant="primary">
          {t('My bookings')}
        </ButtonLink>
        {hasContact(site) && (
          <ButtonLink to={`/${language}/contact`} variant="outline">
            {t('Contact')}
          </ButtonLink>
        )}
        <ButtonLink to={`/${language}/tours`} variant="outline">
          {t('See our tours')}
        </ButtonLink>
      </div>
    </div>
  );
};

export default function Booking({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();

  const paying =
    loaderData.state === 'shown' &&
    loaderData.booking.toPay > 0 &&
    (loaderData.booking.payment === 'pending' || loaderData.returned);

  useWhilePaying(paying);

  if (loaderData.state === 'lost') return <Lost loaderData={loaderData} />;

  if (loaderData.state === 'failed') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-24 sm:px-6">
        <ErrorState
          title={t('The booking could not load')}
          text={t('Your booking is safe. Try again in a moment.')}
        />
      </div>
    );
  }

  const { booking, ways, language, programme } = loaderData;
  const due = booking.toPay > 0 && booking.status !== 'cancelled';

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
      <Steps current={due ? 6 : 5} />
      <h1 className="sr-only">{t('Your booking')}</h1>
      <Confirmation booking={booking} />
      <BookingProgramme
        programme={programme}
        access="guest"
        number={booking.number}
        language={language}
      />
      {due ? (
        <section
          aria-labelledby="pay-heading"
          className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-6"
        >
          <h2 id="pay-heading" className="font-display text-xl font-semibold">
            {t('Payment')}
          </h2>
          {paying && (
            <output className="text-sm text-muted">
              {t('Waiting for the payment to reach the company…')}
            </output>
          )}
          <PayOptions booking={booking} ways={ways} />
        </section>
      ) : (
        <output className="rounded-2xl bg-success-soft p-5 text-sm">
          {booking.status === 'cancelled'
            ? t('Nothing is left to pay on a cancelled booking.')
            : t('Everything is paid.')}
        </output>
      )}
      <section className="flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">{t('What happens next')}</h2>
        <ul className="list-disc ps-5 text-muted">
          <li>
            {t('Keep your reference, {{number}}, for any question about the trip.', {
              number: booking.number,
            })}
          </li>
          <li>{t('This browser keeps the booking, so you can come back to this page.')}</li>
          <li>{t('To change or cancel it, contact the company with your reference.')}</li>
        </ul>
        <CompanyContact />
        <Link
          to={`/${language}/tours/${booking.tourId}`}
          className="mt-2 inline-flex items-center gap-1 self-start font-medium text-brand-ink underline-offset-4 hover:underline"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t('Back to the tour')}
        </Link>
      </section>
    </div>
  );
}
