import { ORPCError } from '@orpc/client';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { data, Link } from 'react-router';
import { endedOr, signInFirst } from '../account/auth.server.ts';
import { TravellerEditor } from '../account/TravellerEditor.tsx';
import { saveTraveller, travellersPage } from '../account/travellers.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { EmptyState } from '../ui/states.tsx';
import type { Route } from './+types/accountTravellers';
import { CompanyContact } from '../layout/CompanyContact.tsx';

export const loader = async ({ context, params, request }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const path = new URL(request.url).pathname;
  const signIn = signInFirst(visit, language, path);

  if (signIn) return signIn;

  try {
    return {
      site: visit.site,
      language,
      page: await travellersPage(visit, params.number, language),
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

  try {
    return await saveTraveller(visit, params.number, await request.formData());
  } catch (error) {
    return endedOr(error, visit, language, path);
  }
};

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Traveller details', noindex: true });

export default function AccountTravellers({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { page, language } = loaderData;

  if (!page) return <EmptyState title={t('This booking isn’t in your account')} />;

  const back = `/${language}/account/bookings/${encodeURIComponent(page.number)}`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link to={back} className="flex items-center gap-1 text-sm font-medium text-brand-ink">
        <ArrowLeft aria-hidden className="size-4" />
        {page.number}
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{t('Traveller details')}</h1>
        <p className="text-muted">
          {page.tourName} · {page.dates}
        </p>
      </header>
      {page.open ? (
        <p className="text-sm text-muted">
          {t(
            'Keep these as they are on each passport or ID. Passport numbers and birth dates are never shown here again once saved.',
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-4 text-sm">
          <output>{t('These details can no longer change online. Contact the company.')}</output>
          <CompanyContact />
        </div>
      )}
      <fieldset disabled={!page.open} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">{t('Travellers')}</legend>
        {page.travellers.map((traveller, at) => (
          <TravellerEditor
            // A save brings the traveller back as TMS keeps them: a new form, with the private
            // fields empty again (on file), and nothing the browser would restore over it.
            key={`${traveller.id}:${JSON.stringify(traveller)}`}
            traveller={traveller}
            place={at + 1}
            today={page.today}
            startDate={page.startDate}
            answer={actionData ?? null}
            language={language}
          />
        ))}
      </fieldset>
    </div>
  );
}
