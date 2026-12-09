import { useTranslation } from 'react-i18next';
import { data, useFetcher } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { BookingList, ListTabs, TABS } from '../account/BookingList.tsx';
import { claimBooking, myBookings, recoverBooking, type When } from '../account/bookings.server.ts';
import { ClaimedNote, ClaimList } from '../account/ClaimList.tsx';
import { GuestAccount } from '../account/GuestAccount.tsx';
import { keptBookings } from '../checkout/booking.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { Button } from '../ui/button.tsx';
import { pageMeta } from '../meta.ts';
import type { Route } from './+types/account';

const whenOf = (value: string | null): When =>
  TABS.find((tab) => tab.when === value)?.when ?? 'upcoming';

/**
 * My bookings for a signed-in traveller, from TMS's `/me`, with the guest bookings this browser
 * keeps to add; signed out, this browser's bookings and the way to sign in.
 */
export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const url = new URL(request.url);

  // A session core just ended: sign in again, told why.
  const again = visit.sessionEnded ? signInFirst(visit, language, url.pathname) : null;

  if (again) return again;

  if (!visit.customer) {
    return {
      site: visit.site,
      language,
      signedIn: false as const,
      kept: await keptBookings(visit, request, language),
    };
  }

  try {
    return {
      site: visit.site,
      language,
      signedIn: true as const,
      show: whenOf(url.searchParams.get('show')),
      added: url.searchParams.get('added'),
      ...(await myBookings(visit, request, language)),
    };
  } catch (error) {
    return endedOr(error, visit, language, url.pathname);
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const form = await request.formData();

  if (form.get('intent') === 'recover' && visit.customer) {
    const code = form.get('code');

    try {
      return await recoverBooking(visit, language, typeof code === 'string' ? code.trim() : '');
    } catch (error) {
      return endedOr(error, visit, language, `/${language}/account`);
    }
  }

  const number = form.get('number');

  if (!visit.customer || typeof number !== 'string') {
    return data({ ok: false as const, number: '', problem: 'failed' as const }, { status: 400 });
  }

  try {
    return await claimBooking(visit, request, number, language);
  } catch (error) {
    return endedOr(error, visit, language, `/${language}/account`);
  }
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, {
    heading: loaderData?.signedIn ? 'My bookings' : 'Your account',
    noindex: true,
  });

export default function Account({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();

  if (!loaderData.signedIn) {
    return <GuestAccount language={loaderData.language} bookings={loaderData.kept} />;
  }

  const { bookings, claimable, show, language, added } = loaderData;
  const refused = actionData && 'ok' in actionData && actionData.number ? actionData : null;

  const counts = {
    upcoming: bookings.filter((booking) => booking.when === 'upcoming').length,
    past: bookings.filter((booking) => booking.when === 'past').length,
    cancelled: bookings.filter((booking) => booking.when === 'cancelled').length,
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold">{t('My bookings')}</h1>
      <ClaimedNote number={added} />
      <ListTabs current={show} counts={counts} />
      <BookingList bookings={bookings} when={show} language={language} />
      <ClaimList numbers={claimable} refused={refused} />
      <RecoveryForm />
    </div>
  );
}

const RecoveryForm = () => {
  const { t } = useTranslation();
  const fetcher = useFetcher<Route.ComponentProps['actionData']>();
  const answer = fetcher.data;

  return (
    <details className="rounded-xl border border-line p-4">
      <summary className="cursor-pointer font-medium">
        {t('Recover a booking with an office code')}
      </summary>
      <fetcher.Form method="post" className="mt-3 flex max-w-md flex-col gap-3">
        <input type="hidden" name="intent" value="recover" />
        <p className="text-sm text-muted">
          {t(
            'Use the one-time code from the travel company’s office within 30 minutes. You must be signed in to the account the office verified.',
          )}
        </p>
        <label className="flex flex-col gap-2">
          {t('Booking recovery code')}
          <input
            name="code"
            type="password"
            autoComplete="off"
            required
            maxLength={80}
            className="rounded-lg border border-line bg-surface px-3 py-2"
          />
        </label>
        {answer && 'recovered' in answer && (
          <p role="alert">
            {t('This code has expired or does not match this account. Ask the office to check it.')}
          </p>
        )}
        <Button type="submit" disabled={fetcher.state !== 'idle'}>
          {t('Add booking')}
        </Button>
      </fetcher.Form>
    </details>
  );
};
