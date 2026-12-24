import { useTranslation } from 'react-i18next';
import { attempt } from '../catalogue.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { DestinationTile } from '../tours/DestinationTile.tsx';
import { Breadcrumbs } from '../ui/breadcrumbs.tsx';
import { EmptyState, ErrorState } from '../ui/states.tsx';
import type { Route } from './+types/destinations';

export const loader = async ({ context, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const language = languageOf(visit.site, params.lang);
  const facets = await attempt(visit, 'the facets', () => visit.tms.tours.facets({ language }));

  return { site: visit.site, language, destinations: facets?.destinations ?? null };
};

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { heading: 'Destinations' });

export default function Destinations({
  loaderData: { language, destinations },
}: Route.ComponentProps) {
  const { t } = useTranslation();

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Breadcrumbs
        label={t('You are here')}
        trail={[{ label: t('Home'), to: `/${language}` }, { label: t('Destinations') }]}
      />
      <div className="mt-4 mb-8 flex max-w-2xl flex-col gap-2">
        <h1 className="font-display text-4xl font-semibold">{t('Destinations')}</h1>
        <p className="text-muted">{t('Pick a place to see the tours that go there.')}</p>
      </div>
      {destinations === null ? (
        <ErrorState
          title={t('The destinations could not load')}
          text={t('Try again in a moment.')}
        />
      ) : destinations.length ? (
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {destinations.map((destination) => (
            <li key={destination.value}>
              <DestinationTile destination={destination} language={language} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={t('No destinations yet')} text={t('New tours will appear here.')} />
      )}
    </div>
  );
}
