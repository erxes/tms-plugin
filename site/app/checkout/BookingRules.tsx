import { useTranslation } from 'react-i18next';
import { useRouteLoaderData } from 'react-router';
import { CompanyContact } from '../layout/CompanyContact.tsx';
import type { loader as rootLoader } from '../root.tsx';
import type { CheckoutPage } from './page.server.ts';

const linkClass = 'self-start font-medium text-brand-ink underline underline-offset-4';

/**
 * What the traveller agrees to by booking, as the company publishes it: the tour's cancellation
 * policy and terms, and the website's booking policy and terms pages. Nothing is filled in for what
 * is missing; the page says so and how to reach the company.
 */
export const BookingRules = ({ tour }: { tour: CheckoutPage['tour'] }) => {
  const { t } = useTranslation();
  const root = useRouteLoaderData<typeof rootLoader>('root');
  const language = root?.language ?? 'en';
  const legal = root?.site.legal;

  const pages = [
    ...(legal?.booking ? [{ label: t('Booking policy'), url: legal.booking }] : []),
    ...(legal?.terms ? [{ label: t('Terms'), url: legal.terms }] : []),
  ];

  const hasTerms = tour.hasTerms || pages.length > 0;

  return (
    <section
      aria-labelledby="rules-heading"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-raised p-5 text-sm"
    >
      <h3 id="rules-heading" className="font-semibold">
        {t('Cancellation and terms')}
      </h3>
      {tour.cancellationPolicy.length ? (
        <ul className="flex flex-col gap-1">
          {tour.cancellationPolicy.map((tier) => (
            <li key={tier.daysBefore} className="flex justify-between gap-4">
              <span>{t('{{count}} days or more before the trip', { count: tier.daysBefore })}</span>
              <span className="shrink-0 font-medium">
                {t('{{percent}}% back', { percent: tier.refundPercent })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            'This tour has no published cancellation policy. Ask the company how cancelling works before you book.',
          )}
        </p>
      )}
      {tour.hasTerms && (
        <a
          href={`/${language}/tours/${tour.id}#practical`}
          target="_blank"
          rel="noopener"
          className={linkClass}
        >
          {t('Read the tour’s terms (opens in a new tab)')}
        </a>
      )}
      {pages.map((page) => (
        <a key={page.label} href={page.url} target="_blank" rel="noopener" className={linkClass}>
          {t('{{page}} (opens in a new tab)', { page: page.label })}
        </a>
      ))}
      {!hasTerms && <p>{t('This tour has no published booking terms.')}</p>}
      {!(tour.cancellationPolicy.length > 0 && hasTerms) && <CompanyContact />}
    </section>
  );
};
