import { ArrowLeft, ArrowRight, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Form, useLocation, useNavigation } from 'react-router';
import {
  attempt,
  cardOf,
  type Filters,
  filtersOf,
  LENGTHS,
  monthLabels,
} from '../catalogue.server.ts';
import { siteContext } from '../context.ts';
import { languageOf } from '../languages.ts';
import { pageMeta } from '../meta.ts';
import {
  ActiveFilters,
  FilterForm,
  type FilterOptions,
  LENGTH_NAMES,
  MARKET_NAMES,
} from '../tours/Filters.tsx';
import { TourCard } from '../tours/TourCard.tsx';
import { Breadcrumbs } from '../ui/breadcrumbs.tsx';
import { Button, ButtonLink } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { SearchField } from '../ui/form.tsx';
import { EmptyState, ErrorState, Skeleton } from '../ui/states.tsx';
import type { Route } from './+types/tours';

const PAGE = 12;

/** The trip lengths the catalogue has tours for. */
const lengthsIn = (range: { min: number; max: number } | null) =>
  range
    ? (['short', 'medium', 'long'] as const).filter((length) => {
        const { minDays = 1, maxDays = 365 }: { minDays?: number; maxDays?: number } =
          LENGTHS[length];

        return range.max >= minDays && range.min <= maxDays;
      })
    : [];

export const loader = async ({ context, request, params }: Route.LoaderArgs) => {
  const visit = context.get(siteContext);
  const url = new URL(request.url);
  const language = languageOf(visit.site, params.lang);
  const filters = filtersOf(url.searchParams);
  const { length, available, ...rest } = filters;

  const [page, facets] = await Promise.all([
    attempt(visit, 'the tours', () =>
      visit.tms.tours.list({
        ...rest,
        ...(length ? LENGTHS[length] : {}),
        ...(available ? { available: true } : {}),
        language,
        limit: PAGE,
      }),
    ),
    attempt(visit, 'the facets', () => visit.tms.tours.facets({ language })),
  ]);

  const options: FilterOptions = {
    destinations: facets?.destinations ?? [],
    categories: facets?.categories ?? [],
    markets: facets?.markets ?? [],
    months: monthLabels(facets?.months ?? [], language),
    lengths: lengthsIn(facets?.durationDays ?? null),
  };

  return {
    site: visit.site,
    language,
    filters,
    options,
    tours: page ? page.items.map((tour) => cardOf(tour, language)) : null,
    total: page?.total ?? 0,
    nextCursor: page?.nextCursor ?? null,
  };
};

export const meta = ({ loaderData, location }: Route.MetaArgs) =>
  pageMeta(loaderData, location.pathname, {
    heading: 'Tours',
    // A filtered or later page is the same catalogue: search engines index the first page.
    noindex: Boolean(location.search),
  });

/** The list's address without the filters in `drop`, on the first page or at `cursor`. */
const without = (filters: Filters, drop: (keyof Filters)[], base: string, cursor?: string) => {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(filters)) {
    if (value && key !== 'cursor' && !drop.some((name) => name === key)) params.set(key, value);
  }

  if (cursor) params.set('cursor', cursor);

  const query = params.toString();

  return query ? `${base}?${query}` : base;
};

const chipsOf = (
  filters: Filters,
  options: FilterOptions,
  base: string,
  t: (key: string) => string,
) => {
  const label = (key: keyof Filters): string | undefined => {
    const value = filters[key];

    if (!value) return undefined;

    if (key === 'market' && filters.market) return t(MARKET_NAMES[filters.market]);

    if (key === 'length' && filters.length) return t(LENGTH_NAMES[filters.length]);

    if (key === 'month')
      return options.months.find((month) => month.value === value)?.label ?? value;

    if (key === 'destination' || key === 'category') {
      const choices = key === 'destination' ? options.destinations : options.categories;

      return choices.find((choice) => choice.value === value)?.label ?? value;
    }

    if (key === 'available') return t('Only tours with seats on sale');

    if (key === 'search') return `“${value}”`;

    return value;
  };

  return (
    ['search', 'destination', 'category', 'market', 'month', 'length', 'available'] as const
  ).flatMap((key) => {
    const text = label(key);

    return text ? [{ label: text, to: without(filters, [key], base) }] : [];
  });
};

const Results = ({ loaderData }: { loaderData: Route.ComponentProps['loaderData'] }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { pathname } = useLocation();
  const { tours, nextCursor, filters, language } = loaderData;
  const base = `/${language}/tours`;

  if (navigation.state === 'loading' && navigation.location.pathname === pathname) {
    return (
      <ul aria-busy className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <li key={index} className="flex flex-col gap-3">
            <Skeleton className="aspect-4/3" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </li>
        ))}
      </ul>
    );
  }

  if (tours === null) {
    return (
      <ErrorState
        title={t('The tours could not load')}
        text={t('Try again in a moment.')}
        action={
          <ButtonLink to={pathname} variant="outline">
            {t('Try again')}
          </ButtonLink>
        }
      />
    );
  }

  if (!tours.length) {
    return (
      <EmptyState
        title={t('No tours match these filters')}
        text={t('Try fewer filters, or another month.')}
        action={
          <ButtonLink to={base} variant="outline">
            {t('Clear all')}
          </ButtonLink>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <ul className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {tours.map((tour, index) => (
          <li key={tour.id}>
            <TourCard tour={tour} eager={index < 3} />
          </li>
        ))}
      </ul>
      {(nextCursor ?? filters.cursor) && (
        <nav aria-label={t('Pages')} className="flex flex-wrap items-center justify-center gap-3">
          {filters.cursor && (
            <ButtonLink to={without(filters, [], base)} variant="outline">
              <ArrowLeft aria-hidden className="size-4" />
              {t('First page')}
            </ButtonLink>
          )}
          {nextCursor && (
            <ButtonLink to={without(filters, [], base, nextCursor)} variant="primary">
              {t('Next page')}
              <ArrowRight aria-hidden className="size-4" />
            </ButtonLink>
          )}
        </nav>
      )}
    </div>
  );
};

/** Words to search the catalogue for, keeping the other filters. */
const CatalogueSearch = ({ base, filters }: { base: string; filters: Filters }) => {
  const { t } = useTranslation();

  return (
    <search className="w-full sm:w-auto">
      <Form method="get" action={base} className="flex gap-2">
        {Object.entries(filters).map(([key, value]) =>
          value && key !== 'search' && key !== 'cursor' ? (
            <input key={key} type="hidden" name={key} value={value} />
          ) : null,
        )}
        <SearchField
          name="search"
          defaultValue={filters.search ?? ''}
          aria-label={t('Search tours')}
          placeholder={t('Search by tour or place')}
          className="flex-1 sm:w-72"
        />
        <Button type="submit" variant="primary">
          {t('Search')}
        </Button>
      </Form>
    </search>
  );
};

export default function Tours({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const [filtering, setFiltering] = useState(false);
  const { language, filters, options, total, tours } = loaderData;
  const base = `/${language}/tours`;
  const chips = chipsOf(filters, options, base, t);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Breadcrumbs
        label={t('You are here')}
        trail={[{ label: t('Home'), to: `/${language}` }, { label: t('Tours') }]}
      />
      <div className="mt-4 mb-8 flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-semibold">{t('Tours')}</h1>
            {tours !== null && (
              <p className="mt-2 text-muted" aria-live="polite">
                {t('{{count}} tours', { count: total })}
              </p>
            )}
          </div>
          <CatalogueSearch base={base} filters={filters} />
        </div>
        <ActiveFilters chips={chips} clear={base} />
      </div>
      <div className="grid gap-8 lg:grid-cols-12">
        <aside aria-label={t('Filters')} className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-24 rounded-2xl border border-line bg-raised p-5">
            <h2 className="mb-4 font-display text-lg font-semibold">{t('Filters')}</h2>
            <FilterForm action={base} filters={filters} options={options} live />
          </div>
        </aside>
        <div className="flex flex-col gap-6 lg:col-span-9">
          <Button
            variant="outline"
            className="self-start lg:hidden"
            onClick={() => setFiltering(true)}
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            {t('Filters')}
            {chips.length > 0 && (
              <span className="rounded-full bg-brand px-2 text-xs text-brand-fg">
                {chips.length}
              </span>
            )}
          </Button>
          <Results loaderData={loaderData} />
        </div>
      </div>
      <Dialog
        open={filtering}
        onClose={() => setFiltering(false)}
        title={t('Filters')}
        closeLabel={t('Close the filters')}
        side="right"
      >
        <div className="p-5">
          <FilterForm
            action={base}
            filters={filters}
            options={options}
            onApplied={() => setFiltering(false)}
          />
        </div>
      </Dialog>
    </div>
  );
}
