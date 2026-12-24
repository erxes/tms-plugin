import { useTranslation } from 'react-i18next';
import {
  attempt,
  cardOf,
  type DepartureView,
  departureOf,
  monthLabels,
} from '../catalogue.server.ts';
import { type SiteRequest, siteContext } from '../context.ts';
import { About, Closing, Reach } from '../home/Company.tsx';
import { Hero } from '../home/Hero.tsx';
import { DepartureRow, Featured, Section } from '../home/sections.tsx';
import { hasContact } from '../layout/nav.ts';
import { type Language, languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import { DestinationTile } from '../tours/DestinationTile.tsx';
import type { Route } from './+types/home';

/** The tours the company chose, in its order; else its newest six. */
const featuredOf = async (visit: SiteRequest, language: Language) => {
  const chosen = visit.site.featuredTourIds;

  if (!chosen.length) {
    const newest = await attempt(visit, 'the newest tours', () =>
      visit.tms.tours.list({ language, limit: 6 }),
    );

    return newest && { chosen: false, items: newest.items };
  }

  const picked = await attempt(visit, 'the featured tours', () =>
    visit.tms.tours.list({ language, ids: chosen.join(','), limit: chosen.length }),
  );

  return (
    picked && {
      chosen: true,
      items: picked.items.toSorted((a, b) => chosen.indexOf(a.id) - chosen.indexOf(b.id)),
    }
  );
};

/**
 * Whether the next departures say more than the featured cards, which show each tour's next date
 * already: a date of a tour not featured, or a second date of one that is.
 */
const addsTo = (featured: { id: string }[] | null, departures: DepartureView[]) => {
  const shown = new Set(featured?.map((tour) => tour.id));
  const tours = new Set(departures.map((departure) => departure.tourId));

  return (
    departures.some((departure) => !shown.has(departure.tourId)) || tours.size < departures.length
  );
};

export const loader = async ({ context, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const { site } = visit;
  const language = languageOf(site, params.lang);

  const [tours, departures, facets] = await Promise.all([
    featuredOf(visit, language),
    attempt(visit, 'the next departures', () => visit.tms.departures.list({ language, limit: 6 })),
    attempt(visit, 'the facets', () => visit.tms.tours.facets({ language })),
  ]);

  const featured = tours?.items.map((tour) => cardOf(tour, language)) ?? null;
  const places = facets?.destinations ?? [];
  const upcoming = departures?.items.map((departure) => departureOf(departure, language)) ?? null;

  // The destinations the company highlights, in its order, while its tours still go there.
  const destinations = site.destinations.length
    ? site.destinations.flatMap((name) => places.filter((place) => place.value === name))
    : places.slice(0, 8);

  const hero =
    site.hero ??
    featured?.find((tour) => tour.picture)?.picture ??
    places.find((destination) => destination.picture)?.picture ??
    null;

  return {
    site,
    language,
    hero,
    featured,
    chosen: tours?.chosen ?? false,
    total: facets?.total ?? 0,
    departures: upcoming && addsTo(featured, upcoming) ? upcoming : null,
    destinations,
    months: monthLabels(facets?.months ?? [], language),
  };
};

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, { image: loaderData?.hero });

export default function Home({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { site, language, featured, chosen, total, departures, destinations } = loaderData;
  const tours = `/${language}/tours`;

  return (
    <>
      <Hero loaderData={loaderData} />
      <Section
        id="featured"
        title={t('Featured tours')}
        lead={
          chosen
            ? t('Tours we recommend, with their next dates and the price they start from.')
            : t('Our newest tours, with their next dates and the price they start from.')
        }
        more={
          total > (featured?.length ?? 0)
            ? { to: tours, label: t('See all {{count}} tours', { count: total }) }
            : undefined
        }
      >
        <Featured tours={featured} />
      </Section>
      {departures && departures.length > 0 && (
        <div className="bg-sunken">
          <Section
            id="departures"
            title={t('Upcoming departures')}
            lead={t('The next dates on sale, with the seats left on each.')}
            more={{ to: `${tours}?available=true`, label: t('See tours with seats') }}
          >
            <ul className="flex flex-col gap-3">
              {departures.map((departure) => (
                <DepartureRow key={departure.id} departure={departure} language={language} />
              ))}
            </ul>
          </Section>
        </div>
      )}
      {destinations.length > 0 && (
        <Section
          id="destinations"
          title={t('Destinations')}
          lead={t('Where our tours go.')}
          more={{ to: `/${language}/destinations`, label: t('All destinations') }}
        >
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {destinations.map((destination) => (
              <li key={destination.value}>
                <DestinationTile destination={destination} language={language} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {site.about[language] && <About name={site.name} text={site.about[language]} />}
      {hasContact(site) && <Reach site={site} language={language} />}
      <Closing to={tours} />
    </>
  );
}
