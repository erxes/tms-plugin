import { randomUUID } from 'node:crypto';
import { useTranslation } from 'react-i18next';
import { data, Form, Link, useNavigation } from 'react-router';
import { attempt, tourOf } from '../catalogue.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { sendEnquiry } from '../tours/enquiry.server.ts';
import { Button } from '../ui/button.tsx';
import { EmptyState, ErrorState } from '../ui/states.tsx';
import { EnquiryFields, EnquiryProblem } from '../tours/EnquiryFields.tsx';
import type { Route } from './+types/tourEnquiry';

export const loader = async ({ context, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site } = visit;
  const language = languageOf(site, params.lang);

  const [tour, settings] = await Promise.all([
    tourOf(visit, params.id, language),
    attempt(visit, 'the settings', () => visit.tms.site()),
  ]);

  const base = { site, language, back: `/${language}/tours/${encodeURIComponent(params.id)}` };

  if (tour === undefined || !settings)
    return data({ ...base, state: 'failed' as const }, { status: 503 });

  if (!tour?.enquiryEligible || !settings.takesEnquiries || site.preview)
    return data({ ...base, state: 'unavailable' as const }, { status: 404 });

  return {
    ...base,
    state: 'form' as const,
    name: tour.name,
    requestId: randomUUID(),
    today: settings.today,
  };
};

export const action = ({ context, params, request }: Route.ActionArgs) =>
  sendEnquiry(context.get(siteContext), request, params.id);

export const headers = () => ({ 'Cache-Control': 'private, no-store' });

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Tour enquiry', noindex: true });

export default function TourEnquiry({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const busy = useNavigation().state !== 'idle';
  const { back } = loaderData;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-10 sm:px-6">
      <Link to={back} className="self-start text-sm font-medium text-brand-ink">
        {t('Back to the tour')}
      </Link>
      {actionData?.received ? (
        <h1 className="font-display text-3xl font-semibold">
          {t('The company received your enquiry')}
        </h1>
      ) : loaderData.state === 'unavailable' ? (
        <EmptyState title={t('This tour is unavailable for online enquiries.')} />
      ) : loaderData.state === 'failed' ? (
        <ErrorState
          title={t('The enquiry form could not load')}
          text={t('Try again in a moment.')}
        />
      ) : (
        <>
          <header className="flex flex-col gap-2">
            <h1 className="font-display text-3xl font-semibold">{t('Enquire about this tour')}</h1>
            <p className="font-medium">{loaderData.name}</p>
            <p className="text-sm text-muted">
              {t(
                'This sends a request to the company. It does not confirm a booking or take payment.',
              )}
            </p>
          </header>
          {actionData && <EnquiryProblem problem={actionData.problem} />}
          <Form method="post" className="flex flex-col gap-4">
            <input
              type="hidden"
              name="requestId"
              value={actionData?.requestId ?? loaderData.requestId}
            />
            <EnquiryFields today={loaderData.today} />
            <Button type="submit" variant="primary" disabled={busy} className="self-start">
              {busy ? t('Sending…') : t('Send enquiry')}
            </Button>
          </Form>
        </>
      )}
    </div>
  );
}
