import { ORPCError } from '@orpc/client';
import { ArrowLeft, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { data, Form, Link, redirect, useNavigation } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { siteContext } from '../context.ts';
import { moneyOf } from '../format.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { Button } from '../ui/button.tsx';
import { Field, TextArea } from '../ui/form.tsx';
import { EmptyState } from '../ui/states.tsx';
import type { Route } from './+types/accountCancel';
import { CompanyContact } from '../layout/CompanyContact.tsx';

// Asking the company to cancel a booking: its policy, what cancelling today would refund by it,
// and a reason if they like. Asking cancels nothing: the company decides, and the booking page
// shows where it stands.

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;
  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  const me = visit.guest(null).me.bookings;

  try {
    const [booking, state] = await Promise.all([
      me.get({ number: params.number }),
      me.cancellation({ number: params.number }),
    ]);

    const money = (amount: number) => moneyOf(amount, state.currency, language);

    return {
      site: visit.site,
      language,
      page: {
        number: booking.number,
        tourName: booking.tourName,
        paid: money(booking.paidAmount),
        requestable: state.requestable && state.request?.status !== 'pending',
        policy: state.policy,
        // With no policy, TMS's estimate is nothing back by default, not a rule the traveller agreed.
        estimate:
          state.policy.length > 0 && state.estimate
            ? { percent: state.estimate.percent, amount: money(state.estimate.amount) }
            : null,
      },
    };
  } catch (error) {
    if (error instanceof ORPCError && error.status === 404) {
      return data({ site: visit.site, language, page: null }, { status: 404 });
    }

    return endedOr(error, visit, language, path);
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;
  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  const form = await request.formData();
  const reason = form.get('reason');

  try {
    await visit.guest(null).me.bookings.requestCancellation({
      number: params.number,
      reason: typeof reason === 'string' ? reason.slice(0, 500) : '',
    });

    return redirect(`/${language}/account/bookings/${encodeURIComponent(params.number)}`);
  } catch (error) {
    if (error instanceof ORPCError && (error.status === 409 || error.status === 404)) {
      return data({ problem: 'closed' as const });
    }

    return endedOr(error, visit, language, path);
  }
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Request cancellation', noindex: true });

type Page = NonNullable<Route.ComponentProps['loaderData']['page']>;

/** The policy the booking was sold with, and what cancelling today would refund by it. */
const Policy = ({ page }: { page: Page }) => {
  const { t } = useTranslation();

  return (
    <section
      aria-labelledby="policy-heading"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5 text-sm"
    >
      <h2 id="policy-heading" className="font-semibold">
        {t('Cancellation policy')}
      </h2>
      {page.policy.length ? (
        <ul className="flex flex-col gap-1">
          {page.policy.map((tier) => (
            <li key={tier.daysBefore} className="flex justify-between gap-4">
              <span>{t('{{count}} days or more before the trip', { count: tier.daysBefore })}</span>
              <span className="font-medium">
                {t('{{percent}}% back', { percent: tier.refundPercent })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p>
            {t(
              'This booking was made without a published cancellation policy. Whether any money comes back is up to the company: ask them before you cancel.',
            )}
          </p>
          <CompanyContact />
        </>
      )}
      {page.estimate && (
        <p className="rounded-xl bg-sunken p-3">
          {t(
            'Cancelled today, about {{amount}} ({{percent}}%) of the {{paid}} you paid would come back. The company works out the final amount when it cancels.',
            {
              amount: page.estimate.amount,
              percent: page.estimate.percent,
              paid: page.paid,
            },
          )}
        </p>
      )}
    </section>
  );
};

export default function AccountCancel({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { page, language } = loaderData;

  if (!page) {
    return <EmptyState title={t('This booking isn’t in your account')} />;
  }

  const back = `/${language}/account/bookings/${encodeURIComponent(page.number)}`;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Link to={back} className="flex items-center gap-1 text-sm font-medium text-brand-ink">
        <ArrowLeft aria-hidden className="size-4" />
        {page.number}
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{t('Request cancellation')}</h1>
        <p className="text-muted">{page.tourName}</p>
      </header>
      <Policy page={page} />
      <p className="flex items-start gap-2 rounded-2xl bg-warning-soft p-4 text-sm">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t(
          'Sending a request doesn’t cancel your booking. The company reviews it, and this page’s booking shows their answer.',
        )}
      </p>
      {actionData?.problem && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl bg-danger-soft p-4 text-sm">
          <p className="text-danger">
            {t('This booking can no longer be cancelled online. Contact the company.')}
          </p>
          <CompanyContact />
        </div>
      )}
      {page.requestable ? (
        <Form method="post" className="flex flex-col gap-4">
          <Field label={t('Why are you cancelling?')} optional={t('optional')}>
            {(ids) => <TextArea {...ids} name="reason" maxLength={500} />}
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t('Sending…') : t('Send the request')}
            </Button>
            <Link to={back} className="inline-flex h-11 items-center px-4 text-sm font-medium">
              {t('Keep my booking')}
            </Link>
          </div>
        </Form>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">
            {t(
              'A request is already with the company, or this booking can no longer be cancelled.',
            )}
          </p>
          <CompanyContact />
        </div>
      )}
    </div>
  );
}
