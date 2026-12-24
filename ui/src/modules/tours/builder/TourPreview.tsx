import {
  IconCalendar,
  IconCheck,
  IconClock,
  IconMapPin,
  IconMountain,
  IconX,
} from '@tabler/icons-react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Badge, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PreviewGuidance } from './PreviewGuidance.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { day, isoDay, label, money } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { LANGUAGE_NAMES } from '@/tours/languages.ts';
import { mealName } from '@/tours/meals.ts';

type Preview = Outputs['tours']['preview'];

type Shown = Preview['pictures'][number];

const List = ({
  title,
  items,
  icon: Icon,
}: {
  title: string;
  items: string[];
  icon: typeof IconCheck;
}) =>
  items.length > 0 && (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );

/** Pictures as the customer sees them, the cover large; `name` says whose they are. */
const Gallery = ({
  pictures,
  name,
  large = true,
}: {
  pictures: Shown[];
  name: string;
  large?: boolean;
}) => {
  const [cover, ...rest] = pictures;

  if (!cover) return null;

  return (
    <div className="flex flex-col gap-2">
      <figure className="overflow-hidden rounded-lg bg-muted">
        <img
          src={cover.url}
          alt={cover.decorative ? '' : cover.alt || name}
          className={
            large ? 'aspect-video w-full object-cover' : 'aspect-video w-full max-w-sm object-cover'
          }
        />
        {cover.caption && (
          <figcaption className="p-2 text-xs text-muted-foreground">{cover.caption}</figcaption>
        )}
      </figure>
      {rest.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {rest.map((picture) => (
            <li key={picture.fileId}>
              <figure className="min-w-0">
                <img
                  src={picture.url}
                  alt={picture.decorative ? '' : picture.alt || name}
                  className="aspect-square w-full rounded-md object-cover"
                  loading="lazy"
                />
                {picture.caption && (
                  <figcaption className="mt-1 text-xs break-words whitespace-pre-line">
                    {picture.caption}
                  </figcaption>
                )}
              </figure>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/**
 * The itinerary version the preview shows, day by day in the language read, each day with its
 * pictures.
 */
const Days = ({ preview }: { preview: Preview }) => {
  const { t } = useTranslation('tms');

  if (!preview.itineraryId) {
    return <p className="text-sm text-muted-foreground">{t('No published itinerary yet')}</p>;
  }

  const { days } = preview;

  return (
    <ol className="flex flex-col gap-3">
      {days.map((entry, index) => (
        <li key={entry.id} className="flex min-w-0 flex-col gap-1 text-sm break-words">
          <span className="font-medium">
            {t('Day {{n}}', { n: entry.dayNumber })} · {entry.title}
          </span>
          {entry.description && <p className="whitespace-pre-wrap">{entry.description}</p>}
          <PreviewGuidance day={entry} />
          <span className="text-xs text-muted-foreground">
            {[
              [entry.startTime, entry.endTime].filter(Boolean).join('–'),
              entry.location,
              entry.activities.join(', '),
              entry.accommodation,
              entry.transport,
              entry.meals.map((meal) => mealName(t, meal)).join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {/* A day's pictures follow its last entry. */}
          {days[index + 1]?.dayNumber !== entry.dayNumber && (
            <Gallery
              large={false}
              name={entry.title}
              pictures={preview.dayPictures.filter(
                (picture) => picture.dayNumber === entry.dayNumber,
              )}
            />
          )}
        </li>
      ))}
    </ol>
  );
};

/** What it costs, from its active price rules, and when it runs. */
const Selling = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const prices = useQuery(orpc.prices.list.queryOptions({ input: { tourId: tour.id } }));

  const departures = useQuery({
    ...orpc.departures.list.queryOptions({
      input: { tourId: tour.id, status: 'open', from: isoDay(0), limit: 5 },
    }),
    enabled: tour.scheduling === 'scheduled',
  });

  const rules = (prices.data ?? []).filter((rule) => rule.active && !rule.departureId);

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <h3 className="font-semibold">{t('Price')}</h3>
      {tour.pricingMode === 'on_request' || !rules.length ? (
        <p>{t('On request')}</p>
      ) : (
        <ul>
          {rules.map((rule) => (
            <li key={rule.id}>
              {label(rule.passengerType)}: {money(rule.amount, tour.currency)}
            </li>
          ))}
        </ul>
      )}
      <h3 className="font-semibold">{t('Schedule across all channels')}</h3>
      {tour.scheduling === 'on_request' ? (
        <p>{t('Runs on request: dates are agreed with each customer.')}</p>
      ) : (departures.data?.items.length ?? 0) > 0 ? (
        <ul>
          {departures.data?.items.map((departure) => (
            <li key={departure.id} className="flex items-center gap-2">
              <IconCalendar className="size-4 text-muted-foreground" aria-hidden />
              {day(departure.startDate)} ·{' '}
              {t('{{seats}} free', { seats: departure.availableSeats })}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t('No open departures')}</p>
      )}
    </section>
  );
};

const PreviewHeading = ({ preview, duration }: { preview: Preview; duration?: number }) => {
  const { t } = useTranslation('tms');
  const { words } = preview;

  return (
    <header className="flex flex-col gap-1">
      <h2 className="text-lg font-semibold">{words.name}</h2>
      {words.summary && <p className="text-sm text-muted-foreground">{words.summary}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {duration !== undefined && (
          <Badge variant="muted">
            <IconClock aria-hidden className="size-3" />
            {t('Days: {{days}}', { days: duration })}
          </Badge>
        )}
        {words.difficulty && (
          <Badge variant="muted">
            <IconMountain aria-hidden className="size-3" />
            <span className="sr-only">{t('Difficulty')}</span>
            {words.difficulty}
          </Badge>
        )}
        {preview.destinations.map((place) => (
          <Badge key={place} variant="muted">
            <IconMapPin aria-hidden className="size-3" />
            {place}
          </Badge>
        ))}
      </div>
    </header>
  );
};

/** The tour as a customer would read it, in one language, built from what is saved. */
export const TourPreview = ({
  tour,
  read,
  version,
  current,
}: {
  tour: Tour;
  read: UseQueryResult<Preview>;
  /** A published version; left out, staff's draft as it is now. */
  version?: number;
  current?: number;
}) => {
  const { t } = useTranslation('tms');

  if (read.isPending) return <Skeleton className="h-64" />;

  if (!read.data) return <ErrorText error={read.error} />;

  const preview = read.data;
  const { words, fallback } = preview;
  const historical = version !== undefined && version !== current;

  const dayFallback =
    fallback.includes('itinerary') && preview.itineraryLanguage !== preview.contentLanguage;

  const fields = fallback.length - (dayFallback ? 1 : 0);

  return (
    <article
      className="flex flex-col gap-4 rounded-lg border p-4"
      aria-label={t('Customer preview')}
    >
      <p className="text-xs font-medium">
        {version === undefined
          ? t('What publishing would show. Travellers do not see it yet.')
          : historical
            ? t('Historical version {{version}}. Kept for reference.', { version })
            : t(
                'Published version {{version}}. Website visibility depends on its channel listing.',
                { version },
              )}
      </p>
      {fields > 0 && (
        <p role="note" className="text-xs text-warning-text">
          {t('Untranslated fields show in {{language}}: {{fields}}.', {
            fields,
            language: t(LANGUAGE_NAMES[preview.contentLanguage]),
          })}
        </p>
      )}
      {dayFallback && (
        <p role="note" className="text-xs text-warning-text">
          {t('Some day information is shown in {{language}}.', {
            language: t(LANGUAGE_NAMES[preview.itineraryLanguage]),
          })}
        </p>
      )}
      <Gallery name={preview.words.name} pictures={preview.pictures} />
      <PreviewHeading preview={preview} duration={historical ? undefined : tour.durationDays} />
      {words.description && <p className="text-sm whitespace-pre-wrap">{words.description}</p>}
      <List title={t('Highlights')} items={words.highlights} icon={IconCheck} />
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('Day by day')}</h3>
        <Days preview={preview} />
      </section>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <List title={t('Included')} items={words.included} icon={IconCheck} />
        <List title={t('Not included')} items={words.excluded} icon={IconX} />
      </div>
      {!historical && <Selling tour={tour} />}
      {words.importantInfo && (
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold">{t('Important information')}</h3>
          <p className="whitespace-pre-wrap">{words.importantInfo}</p>
        </section>
      )}
      {words.terms && (
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold">{t('Terms and conditions')}</h3>
          <p className="whitespace-pre-wrap">{words.terms}</p>
        </section>
      )}
    </article>
  );
};
