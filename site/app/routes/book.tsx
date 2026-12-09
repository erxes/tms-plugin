import { useTranslation } from 'react-i18next';
import { data } from 'react-router';
import { checkoutAction } from '../checkout/actions.server.ts';
import { Checkout } from '../checkout/Checkout.tsx';
import { AccountNote } from '../checkout/AccountNote.tsx';
import { ClosedCheckout } from '../checkout/Closed.tsx';
import { checkoutPage } from '../checkout/page.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { logger } from '../../server/logger.ts';
import { pageMeta } from '../meta.ts';
import { answerOf, revalidates } from '../checkout/unanswered.ts';
import { Breadcrumbs } from '../ui/breadcrumbs.tsx';
import { ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/book';

/** Every answer is this visitor's own: no cache keeps it. */
const PRIVATE = { 'Cache-Control': 'private, no-store' };

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);

  const base = {
    site: visit.site,
    language,
    traveller: visit.customer ? { name: visit.customer.name } : null,
  };

  try {
    const page = await checkoutPage(visit, request, params.departureId, language);

    if (!page)
      return data({ ...base, state: 'missing' as const }, { status: 404, headers: PRIVATE });

    return data(
      { ...base, state: 'shown' as const, page, serverNow: new Date().toISOString() },
      { headers: PRIVATE },
    );
  } catch (error) {
    logger.error({ err: error, site: visit.site.id }, 'TMS did not answer: the checkout');

    return data({ ...base, state: 'failed' as const }, { status: 503, headers: PRIVATE });
  }
};

export const action = async ({ context, params, request }: Route.ActionArgs) => {
  const visit = context.get(siteContext);

  return checkoutAction(visit, request, params.departureId, languageOf(visit.site, params.lang));
};

/** A step that gets no answer says so in the page, which keeps what was typed. */
export const clientAction = ({ serverAction }: Route.ClientActionArgs) => answerOf(serverAction);

export const shouldRevalidate = revalidates;

/** A checkout is the visitor's own: no shared cache keeps the page. */
export const headers = () => PRIVATE;

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Book', noindex: true });

export default function Book({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { site, language } = loaderData;

  if (loaderData.state === 'failed') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-24 sm:px-6">
        <ErrorState title={t('Booking could not open')} text={t('Try again in a moment.')} />
      </div>
    );
  }

  if (loaderData.state === 'missing') {
    return (
      <div className="px-4 sm:px-6">
        <ClosedCheckout why="missing" site={site} language={language} tourId={null} />
      </div>
    );
  }

  const { page, serverNow } = loaderData;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Breadcrumbs
        label={t('You are here')}
        trail={[
          { label: t('Tours'), to: `/${language}/tours` },
          { label: page.tour.name, to: `/${language}/tours/${page.tour.id}` },
          { label: t('Book') },
        ]}
      />
      {page.closed ? (
        <ClosedCheckout why={page.closed} site={site} language={language} tourId={page.tour.id} />
      ) : (
        <>
          <h1 className="mt-5 mb-6 font-display text-3xl font-semibold sm:text-4xl">
            {t('Book {{tour}}', { tour: page.tour.name })}
          </h1>
          <AccountNote language={language} traveller={loaderData.traveller} />
          <Checkout page={page} serverNow={serverNow} />
        </>
      )}
    </div>
  );
}
