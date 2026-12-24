import { IconCircleCheckFilled } from '@tabler/icons-react';
import { Input, Textarea } from 'erxes-ui';
import { useId } from 'react';
import type { useTranslation } from 'react-i18next';
import type { Outputs, Tour } from '~/lib/api.ts';
import { type Language, labelIn, otherLanguage } from './languages.ts';
import { mealName, STANDARD_MEALS } from './meals.ts';

type TFunction = ReturnType<typeof useTranslation<'tms'>>['t'];

type ContentTranslation = Outputs['tourContent']['listTranslations'][number];

type DayWords = NonNullable<Day['translations']['en']>;

export type Day = Outputs['itineraries']['get']['days'][number];

/** One translatable field: the text it is written in, and its translation so far. */
export interface Field {
  name: string;
  label: string;
  original: string | string[];
  value: string | string[];
  long?: boolean;
}

const filled = (value: string | string[]) =>
  Array.isArray(value) ? value.length > 0 : value.trim() !== '';

/** Only fields with text to translate are offered. */
export const translatable = (fields: Field[]) => fields.filter((field) => filled(field.original));

export const translatedCount = (fields: Field[]) =>
  fields.filter((field) => filled(field.value)).length;

/** The tour's own words and their translation, in the order the website shows them. */
export const tourFields = (t: TFunction, tour: Tour, row?: ContentTranslation): Field[] => [
  { name: 'name', label: t('Name'), original: tour.name, value: row?.name ?? '' },
  {
    name: 'difficulty',
    label: t('Difficulty'),
    original: tour.difficulty,
    value: row?.difficulty ?? '',
  },
  {
    name: 'summary',
    label: t('Short description'),
    original: tour.summary,
    value: row?.summary ?? '',
    long: true,
  },
  {
    name: 'description',
    label: t('Full description'),
    original: tour.description,
    value: row?.description ?? '',
    long: true,
  },
  {
    name: 'highlights',
    label: t('Highlights'),
    original: tour.highlights,
    value: row?.highlights ?? [],
  },
  { name: 'included', label: t('Included'), original: tour.included, value: row?.included ?? [] },
  {
    name: 'excluded',
    label: t('Not included'),
    original: tour.excluded,
    value: row?.excluded ?? [],
  },
  {
    name: 'importantInfo',
    label: t('Important information'),
    original: tour.importantInfo,
    value: row?.importantInfo ?? '',
    long: true,
  },
  {
    name: 'terms',
    label: t('Terms and conditions'),
    original: tour.terms,
    value: row?.terms ?? '',
    long: true,
  },
  { name: 'seoTitle', label: t('SEO title'), original: tour.seoTitle, value: row?.seoTitle ?? '' },
  {
    name: 'seoDescription',
    label: t('SEO description'),
    original: tour.seoDescription,
    value: row?.seoDescription ?? '',
    long: true,
  },
];

/** A day's words and their translation; each field's name carries the day's id. */
export const dayFields = (t: TFunction, day: Day, words: DayWords = {}): Field[] =>
  [
    { name: 'title', label: t('Title'), original: day.title, value: words.title ?? '' },
    {
      name: 'description',
      label: t('Description'),
      original: day.description,
      value: words.description ?? '',
      long: true,
    },
    { name: 'location', label: t('Location'), original: day.location, value: words.location ?? '' },
    {
      name: 'activities',
      label: t('Activities'),
      original: day.activities,
      value: words.activities ?? [],
    },
    {
      name: 'meals',
      label: t('Meals'),
      // The website names the standard meals itself: only a member's own words need translating.
      original: day.meals.some((meal) => !STANDARD_MEALS.some((standard) => standard === meal))
        ? day.meals.map((meal) => mealName(t, meal))
        : [],
      value: words.meals ?? [],
    },
    {
      name: 'accommodation',
      label: t('Stay'),
      original: day.accommodation,
      value: words.accommodation ?? '',
    },
    {
      name: 'transport',
      label: t('Transport'),
      original: day.transport,
      value: words.transport ?? '',
    },
    {
      name: 'meetingPoint',
      label: t('Meeting point'),
      original: day.meetingPoint,
      value: words.meetingPoint ?? '',
    },
    {
      name: 'preparation',
      label: t('What to bring and wear'),
      original: day.preparation,
      value: words.preparation ?? '',
      long: true,
    },
    {
      name: 'safety',
      label: t('Safety and accessibility'),
      original: day.safety,
      value: words.safety ?? '',
      long: true,
    },
    {
      name: 'optionalActivities',
      label: t('Optional activities'),
      original: day.optionalActivities,
      value: words.optionalActivities ?? '',
      long: true,
    },
  ].map((field) => ({ ...field, name: `${field.name}-${day.id}` }));

const LABEL = 'flex items-center gap-1 text-xs font-medium text-muted-foreground';

const Original = ({ value }: { value: string | string[] }) =>
  Array.isArray(value) ? (
    <ul className="list-disc pl-4">
      {value.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="whitespace-pre-wrap">{value}</p>
  );

/** The original on the left, its translation on the right; a list is translated line by line. */
export const FieldRow = ({
  field,
  language,
  disabled,
}: {
  field: Field;
  language: Language;
  disabled: boolean;
}) => {
  const id = useId();
  const list = Array.isArray(field.value);
  const value = Array.isArray(field.value) ? field.value.join('\n') : field.value;
  const rows = Array.isArray(field.original) ? Math.max(field.original.length, 2) : 4;

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>{labelIn(field.label, otherLanguage(language))}</span>
        <div className="flex-1 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          <Original value={field.original} />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className={LABEL}>
          {labelIn(field.label, language)}
          {filled(field.value) && (
            <IconCircleCheckFilled className="size-3.5 text-success" aria-hidden />
          )}
        </label>
        {field.long || list ? (
          <Textarea
            id={id}
            name={field.name}
            defaultValue={value}
            rows={rows}
            disabled={disabled}
          />
        ) : (
          <Input id={id} name={field.name} defaultValue={value} disabled={disabled} />
        )}
      </div>
    </div>
  );
};
