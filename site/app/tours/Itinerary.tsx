import { BedDouble, Bus, Clock, MapPin, Utensils } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../languages.ts';
import type { Photo } from '../ui/gallery.tsx';
import { Picture } from '../ui/picture.tsx';
import { DailyGuidance } from './DailyGuidance.tsx';
import { AccordionItem } from '../ui/accordion.tsx';

export interface Day {
  dayNumber: number;
  title: string;
  images?: string[];
  description: string;
  location: string;
  startTime: string | null;
  endTime: string | null;
  activities: string[];
  meals: string[];
  accommodation: string;
  transport: string;
  meetingPoint?: string;
  meetingTime?: string | null;
  preparation?: string;
  safety?: string;
  optionalActivities?: string;
}

const MEALS: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
};

const Fact = ({
  icon,
  label,
  text,
  showLabel,
}: {
  icon: ReactNode;
  label: string;
  text: string;
  showLabel?: boolean;
}) => (
  <li className="flex items-start gap-2 text-sm">
    <span className="mt-0.5 text-muted">{icon}</span>
    <span>
      <span className={showLabel ? 'font-semibold' : 'sr-only'}>{label}: </span>
      {text}
    </span>
  </li>
);

const DayPhotos = ({ photos, name }: { photos: Photo[]; name: string }) =>
  photos.length > 0 && (
    <div className="grid gap-3 sm:grid-cols-2">
      {photos.map((photo) => (
        <figure key={photo.url} className="min-w-0">
          <div className="aspect-video overflow-hidden rounded-lg">
            <Picture
              src={photo.url}
              alt={photo.alt || name}
              sizes="(max-width: 640px) 100vw, 33vw"
            />
          </div>
          {photo.caption && (
            <figcaption className="mt-1 text-sm wrap-anywhere whitespace-pre-line text-muted">
              {photo.caption}
            </figcaption>
          )}
        </figure>
      ))}
    </div>
  );

/** One day's parts: what happens, where, the meals and the night. */
const DayParts = ({ parts }: { parts: Day[] }) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5">
      {parts.map((part) => (
        <div key={`${part.title}-${part.startTime ?? ''}`} className="flex flex-col gap-3">
          {parts.length > 1 && <h4 className="font-semibold">{part.title}</h4>}
          {part.description && (
            <p className="leading-relaxed break-words whitespace-pre-line text-ink">
              {part.description}
            </p>
          )}
          <DailyGuidance day={part} />
          {part.activities.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {part.activities.map((activity) => (
                <li key={activity} className="rounded-full bg-sunken px-3 py-1 text-sm">
                  {activity}
                </li>
              ))}
            </ul>
          )}
          <DayPhotos
            name={part.title}
            photos={(part.images ?? []).map((url) => ({ url, alt: '', caption: '' }))}
          />
          <ul className="flex flex-col gap-1.5">
            {part.location && (
              <Fact
                icon={<MapPin aria-hidden className="size-4" />}
                label={t('Where')}
                text={part.location}
              />
            )}
            {part.startTime && (
              <Fact
                icon={<Clock aria-hidden className="size-4" />}
                label={t('Departure time')}
                showLabel
                text={part.startTime}
              />
            )}
            {part.endTime && (
              <Fact
                icon={<Clock aria-hidden className="size-4" />}
                label={t('Arrival time')}
                showLabel
                text={part.endTime}
              />
            )}
            {part.transport && (
              <Fact
                icon={<Bus aria-hidden className="size-4" />}
                label={t('Transport')}
                text={part.transport}
              />
            )}
            {part.meals.length > 0 && (
              <Fact
                icon={<Utensils aria-hidden className="size-4" />}
                label={t('Meals')}
                text={part.meals.map((meal) => (MEALS[meal] ? t(MEALS[meal]) : meal)).join(', ')}
              />
            )}
            {part.accommodation && (
              <Fact
                icon={<BedDouble aria-hidden className="size-4" />}
                label={t('Overnight')}
                text={part.accommodation}
              />
            )}
          </ul>
        </div>
      ))}
    </div>
  );
};

/** Whether the day says more than its title: only then does it open. */
const hasBody = (parts: Day[]) =>
  parts.length > 1 ||
  parts.some(
    (part) =>
      (part.images?.length ?? 0) > 0 ||
      part.description ||
      part.activities.length ||
      part.location ||
      part.startTime ||
      part.endTime ||
      part.transport ||
      part.meals.length ||
      part.accommodation ||
      part.meetingPoint ||
      part.meetingTime ||
      part.preparation ||
      part.safety ||
      part.optionalActivities,
  );

/**
 * The tour day by day, as a timeline that opens one day at a time; the first is open, and every day
 * opens without JavaScript. A day with nothing but its title is a plain line, not one that opens
 * onto nothing; a title that only says "Day 2", in any of the site's languages, shows once.
 */
export const Itinerary = ({
  days,
  photos = [],
}: {
  days: Day[];
  photos?: (Photo & { dayNumber: number })[];
}) => {
  const { t, i18n } = useTranslation();
  const numbers = [...new Set(days.map((day) => day.dayNumber))];

  const repeatsLabel = (title: string, number: number) =>
    LANGUAGES.some(
      (language) =>
        i18n.getFixedT(language)('Day {{number}}', { number }).toLocaleLowerCase() ===
        title.toLocaleLowerCase(),
    );

  return (
    <ol className="relative flex flex-col">
      {numbers.map((number, index) => {
        const parts = days.filter((day) => day.dayNumber === number);
        const pictures = photos.filter((photo) => photo.dayNumber === number);
        const title = parts[0]?.title.trim() ?? '';
        const named = title !== '' && !repeatsLabel(title, number);
        const label = t('Day {{number}}', { number });

        const heading = (
          <span className="flex flex-col">
            {named && (
              <span className="text-xs font-semibold tracking-wide text-brand-ink uppercase">
                {label}
              </span>
            )}
            <span className="font-display text-lg font-semibold">{named ? title : label}</span>
          </span>
        );

        return (
          <li key={number} className="relative pl-14">
            <span
              aria-hidden
              className="absolute top-3 left-0 flex size-10 items-center justify-center rounded-full bg-brand text-sm font-semibold text-brand-fg"
            >
              {number}
            </span>
            {index < numbers.length - 1 && (
              <span aria-hidden className="absolute top-14 bottom-0 left-5 w-px bg-line-strong" />
            )}
            {hasBody(parts) || pictures.length ? (
              <AccordionItem open={index === 0} summary={heading}>
                <DayParts parts={parts} />
                <DayPhotos name={title || label} photos={pictures} />
              </AccordionItem>
            ) : (
              <p className="flex min-h-16 items-center py-4">{heading}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
};
