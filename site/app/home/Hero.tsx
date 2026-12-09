import { useTranslation } from 'react-i18next';
import { Form } from 'react-router';
import type { Route } from '../routes/+types/home';
import { Button } from '../ui/button.tsx';
import { Select, SearchField } from '../ui/form.tsx';
import { Picture } from '../ui/picture.tsx';

/**
 * The tour search over the hero: a word, then the destination and the month when the tours have
 * them. On a laptop it is one row, the search taking the room the filters leave; on a tablet the
 * search has a row of its own over the filters and the button.
 */
const HeroSearch = ({ loaderData }: { loaderData: Route.ComponentProps['loaderData'] }) => {
  const { t } = useTranslation();
  const { language, destinations, months } = loaderData;

  return (
    <search aria-label={t('Search tours')}>
      <Form
        method="get"
        action={`/${language}/tours`}
        className="flex flex-col gap-3 rounded-2xl bg-raised p-3 shadow-2xl sm:flex-row sm:flex-wrap lg:flex-nowrap lg:items-center"
      >
        <SearchField
          name="search"
          aria-label={t('Search tours')}
          placeholder={t('Search by tour or place')}
          className="sm:basis-full lg:basis-auto lg:flex-1"
        />
        {destinations.length > 0 && (
          <Select
            name="destination"
            aria-label={t('Destination')}
            defaultValue=""
            className="sm:flex-1 lg:w-52 lg:flex-none"
          >
            <option value="">{t('Any destination')}</option>
            {destinations.map((destination) => (
              <option key={destination.value} value={destination.value}>
                {destination.value}
              </option>
            ))}
          </Select>
        )}
        {months.length > 0 && (
          <Select
            name="month"
            aria-label={t('Travel month')}
            defaultValue=""
            className="sm:flex-1 lg:w-44 lg:flex-none"
          >
            <option value="">{t('Any month')}</option>
            {months.map((month) => (
              <option key={month.value} value={month.value}>
                {month.label}
              </option>
            ))}
          </Select>
        )}
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="sm:flex-1 lg:flex-none lg:px-8"
        >
          {t('Search')}
        </Button>
      </Form>
    </search>
  );
};

/** The home page's top: the company's picture, headline and intro, and the tour search. */
export const Hero = ({ loaderData }: { loaderData: Route.ComponentProps['loaderData'] }) => {
  const { t } = useTranslation();
  const { site, language, hero } = loaderData;

  return (
    <section className="relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-10">
        {hero ? (
          <Picture src={hero} alt="" eager sizes="100vw" />
        ) : (
          // No picture yet: the company's two colours, with no stand-in icon.
          <div className="size-full bg-linear-to-br from-brand via-brand to-accent" />
        )}
        <div className="absolute inset-0 bg-linear-to-t from-photo-shade via-photo-shade/70 to-photo-shade/30" />
      </div>
      <div
        className={`mx-auto flex max-w-7xl flex-col justify-end gap-8 px-4 pt-24 pb-12 sm:px-6 lg:pb-16 ${
          hero ? 'min-h-136 lg:min-h-168' : 'min-h-112 lg:min-h-136'
        }`}
      >
        <div className="flex max-w-3xl flex-col gap-4 text-on-photo">
          <p className="text-sm font-semibold tracking-widest uppercase opacity-90">{site.name}</p>
          <h1 className="font-display text-4xl leading-tight font-semibold break-words sm:text-5xl lg:text-6xl">
            {site.headline[language] || t('Find your next journey')}
          </h1>
          <p className="max-w-2xl text-base whitespace-pre-line opacity-90 sm:text-lg">
            {site.intro[language] ||
              t('Browse the tours {{name}} runs, with their dates, seats and prices.', {
                name: site.name,
              })}
          </p>
        </div>
        <HeroSearch loaderData={loaderData} />
      </div>
    </section>
  );
};
