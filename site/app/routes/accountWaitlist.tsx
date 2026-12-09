import { ArrowLeft, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { data, Form, Link, useNavigation } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { myOffer, takeOffer } from '../account/waitlist.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input } from '../ui/form.tsx';
import { EmptyState } from '../ui/states.tsx';
import type { Route } from './+types/accountWaitlist';
import { CompanyContact } from '../layout/CompanyContact.tsx';

// A waitlist place and its offer, for the signed-in traveller it belongs to. A place in line holds
// no seat; only an open offer does, until its time runs out, and taking it books those seats.

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;
  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  try {
    const page = await myOffer(visit, params.id, language);

    if (!page) return data({ site: visit.site, language, page: null }, { status: 404 });

    return { site: visit.site, language, page };
  } catch (error) {
    return endedOr(error, visit, language, path);
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const signIn = signInFirst(visit, language, new URL(request.url).pathname);

  if (signIn) return signIn;

  return takeOffer(visit, request, params.id, language);
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Waitlist', noindex: true });

type Page = NonNullable<Route.ComponentProps['loaderData']['page']>;

const PROBLEMS = {
  missing: 'Enter a first name for each traveller.',
  gone: 'This offer is no longer open. The seats went back on sale.',
  refused: 'The company couldn’t book these details. Check them, or contact the company.',
} as const;

type Problem = keyof typeof PROBLEMS;

const isProblem = (value: unknown): value is Problem =>
  typeof value === 'string' && Object.hasOwn(PROBLEMS, value);

/** One name per seat offered; the traveller's own comes first, filled in from their profile. */
const OfferForm = ({ page }: { page: Page }) => {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';

  return (
    <Form method="post" className="flex flex-col gap-5">
      <input type="hidden" name="attempt" value={page.attempt} />
      {page.seatNumbers.map((n) => {
        const own = n === 1 ? page.traveller : null;

        return (
          <fieldset key={n} className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">
              {n === 1 ? t('You') : t('Traveller {{n}}', { n })}
            </legend>
            <Field label={t('First name')}>
              {(ids) => (
                <Input
                  {...ids}
                  name={`firstName-${n}`}
                  required
                  maxLength={100}
                  autoComplete={n === 1 ? 'given-name' : 'off'}
                  defaultValue={own?.firstName ?? ''}
                />
              )}
            </Field>
            <Field label={t('Last name')} optional={t('optional')}>
              {(ids) => (
                <Input
                  {...ids}
                  name={`lastName-${n}`}
                  maxLength={100}
                  autoComplete={n === 1 ? 'family-name' : 'off'}
                  defaultValue={own?.lastName ?? ''}
                />
              )}
            </Field>
          </fieldset>
        );
      })}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t('Booking…') : t('Book these seats')}
        </Button>
      </div>
    </Form>
  );
};

/** What the page says for each state of the place in line. */
const Status = ({ page, language }: { page: Page; language: string }) => {
  const { t } = useTranslation();

  if (page.state === 'offered') {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-warning-soft p-4 text-sm">
        <Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t('{{count}} seats are held for you until {{until}}. Book them before then.', {
          count: page.seats,
          until: page.until,
        })}
      </p>
    );
  }

  if (page.state === 'waiting') {
    return (
      <p className="rounded-2xl bg-sunken p-4 text-sm">
        {t(
          'You are number {{position}} on the waitlist. No seat is held for you yet: if one frees up, we send you an offer.',
          { position: page.position ?? '—' },
        )}
      </p>
    );
  }

  if (page.state === 'expired') {
    return (
      <p className="rounded-2xl bg-sunken p-4 text-sm">
        {t('This offer has expired. The seats went back on sale.')}
      </p>
    );
  }

  if (page.state === 'booked') {
    return (
      <p className="rounded-2xl bg-success-soft p-4 text-sm">
        {t('You booked this offer.')}{' '}
        {page.bookingNumber && (
          <Link
            to={`/${language}/account/bookings/${encodeURIComponent(page.bookingNumber)}`}
            className="font-medium text-brand-ink underline"
          >
            {t('Open booking {{number}}', { number: page.bookingNumber })}
          </Link>
        )}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-sunken p-4 text-sm">
      <p>{t('This waitlist place is closed. Contact the company if you still want to travel.')}</p>
      <CompanyContact />
    </div>
  );
};

export default function AccountWaitlist({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { page, language } = loaderData;
  const problem = isProblem(actionData?.problem) ? actionData.problem : undefined;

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
          title={t('This waitlist offer isn’t in your account')}
          text={t('Sign in with the account the offer was sent to, or contact the company.')}
        />
      </div>
    );
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      {back}
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{t('Waitlist')}</h1>
        {page.trip && (
          <p className="text-muted">
            {page.trip.name} · {page.trip.dates}
          </p>
        )}
      </header>
      {problem && (
        <p role="alert" className="rounded-2xl bg-danger-soft p-4 text-sm text-danger">
          {t(PROBLEMS[problem])}
        </p>
      )}
      <Status page={page} language={language} />
      {page.state === 'offered' && <OfferForm page={page} />}
    </div>
  );
}
