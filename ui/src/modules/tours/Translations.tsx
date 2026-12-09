import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Textarea } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CardForm } from '~/components/SaveForm.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { itemsOf, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Translated = Outputs['translations']['list']['items'][number];

type Day = Outputs['itineraries']['get']['days'][number];

const LANGUAGE_NAMES = new Intl.DisplayNames(undefined, { type: 'language' });

const languageName = (code: string) => {
  const name = LANGUAGE_NAMES.of(code);

  return name && name !== code ? `${name} (${code})` : code;
};

/** One field: the default text to read from, next to its translation. */
const Pair = ({
  label,
  name,
  original,
  value,
  long,
  disabled,
}: {
  label: string;
  name: string;
  original: string;
  value: string;
  long?: boolean;
  disabled: boolean;
}) => {
  const id = useId();
  const Field = long ? Textarea : Input;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <p className="rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
          {original || '—'}
        </p>
        <Field id={id} name={name} defaultValue={value} disabled={disabled} />
      </div>
    </div>
  );
};

const list = (items: string[] | undefined) => (items ?? []).join(', ');

const TourFields = ({
  tour,
  row,
  disabled,
}: {
  tour: Tour;
  row?: Translated;
  disabled: boolean;
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <Pair
        label={t('Name')}
        name="name"
        original={tour.name}
        value={row?.name ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Description')}
        name="description"
        original={tour.description}
        value={row?.description ?? ''}
        long
        disabled={disabled}
      />
      <Pair
        label={t('Category')}
        name="category"
        original={tour.category}
        value={row?.category ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Destination')}
        name="destination"
        original={tour.destination}
        value={row?.destination ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Type')}
        name="tourType"
        original={tour.market ?? ''}
        value={row?.tourType ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Difficulty')}
        name="difficulty"
        original={tour.difficulty}
        value={row?.difficulty ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Included')}
        name="included"
        original={list(tour.included)}
        value={list(row?.included)}
        disabled={disabled}
      />
      <Pair
        label={t('Not included')}
        name="excluded"
        original={list(tour.excluded)}
        value={list(row?.excluded)}
        disabled={disabled}
      />
    </>
  );
};

const DayFields = ({ day, row, disabled }: { day: Day; row?: Translated; disabled: boolean }) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${field}-${day.id}`;

  return (
    <Section title={t('Day {{n}}', { n: day.dayNumber })}>
      <Pair
        label={t('Title')}
        name={name('title')}
        original={day.title}
        value={row?.title ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Description')}
        name={name('description')}
        original={day.description}
        value={row?.description ?? ''}
        long
        disabled={disabled}
      />
      <Pair
        label={t('Location')}
        name={name('location')}
        original={day.location}
        value={row?.location ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Activities')}
        name={name('activities')}
        original={list(day.activities)}
        value={list(row?.activities)}
        disabled={disabled}
      />
      <Pair
        label={t('Accommodation')}
        name={name('accommodation')}
        original={day.accommodation}
        value={row?.accommodation ?? ''}
        disabled={disabled}
      />
      <Pair
        label={t('Transport')}
        name={name('transport')}
        original={day.transport}
        value={row?.transport ?? ''}
        disabled={disabled}
      />
    </Section>
  );
};

const itemsFrom = (form: FormData, tour: Tour, days: Day[]) => [
  {
    objectType: 'tour' as const,
    objectId: tour.id,
    name: text(form, 'name'),
    description: text(form, 'description'),
    category: text(form, 'category'),
    destination: text(form, 'destination'),
    tourType: text(form, 'tourType'),
    difficulty: text(form, 'difficulty'),
    included: itemsOf(text(form, 'included')),
    excluded: itemsOf(text(form, 'excluded')),
  },
  ...days.map((day) => {
    const field = (name: string) => text(form, `${name}-${day.id}`);

    return {
      objectType: 'itinerary_day' as const,
      objectId: day.id,
      title: field('title'),
      description: field('description'),
      location: field('location'),
      activities: itemsOf(field('activities')),
      accommodation: field('accommodation'),
      transport: field('transport'),
    };
  }),
];

const useDays = (itineraryId: string | null) =>
  useQuery({
    ...orpc.itineraries.get.queryOptions({ input: { id: itineraryId ?? '' } }),
    enabled: itineraryId !== null,
  }).data?.days ?? [];

/** The tour and its current itinerary's days in one language. */
const LanguageForm = ({ tour, language }: { tour: Tour; language: string }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const editable = can('tms.tour.manage') && !readOnly;

  const query = useQuery(
    orpc.translations.list.queryOptions({ input: { tourId: tour.id, language } }),
  );

  const days = useDays(query.data?.itineraryId ?? null);
  const after = useAfterChange([orpc.translations.key()]);
  const save = useMutation(orpc.translations.save.mutationOptions(after));
  const remove = useMutation(orpc.translations.remove.mutationOptions(after));

  if (!query.data) return <ErrorText error={query.error} />;

  const rows = new Map(query.data.items.map((row) => [row.objectId, row]));

  const fields = (
    <>
      <TourFields tour={tour} row={rows.get(tour.id)} disabled={!editable} />
      {days.map((day) => (
        <DayFields key={day.id} day={day} row={rows.get(day.id)} disabled={!editable} />
      ))}
    </>
  );

  return (
    <Section
      title={languageName(language)}
      actions={
        editable &&
        query.data.items.length > 0 && (
          <Button
            variant="outline"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ tourId: tour.id, language })}
          >
            {t('Remove translation')}
          </Button>
        )
      }
    >
      <p className="text-xs text-muted-foreground">
        {t('An empty field shows the original text on the website.')}
      </p>
      {editable ? (
        <CardForm
          key={query.dataUpdatedAt}
          save={(form) =>
            save.mutate({ tourId: tour.id, language, items: itemsFrom(form, tour, days) })
          }
          error={save.error ?? remove.error}
          pending={save.isPending}
        >
          {fields}
        </CardForm>
      ) : (
        <div className="flex flex-col gap-3">{fields}</div>
      )}
    </Section>
  );
};

/** The tour's text in each language Settings offers besides the one it is written in. */
export const Translations = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const languages = settings.data?.languages ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const shown = languages.find((language) => language === picked) ?? languages[0];

  if (!settings.data) return <ErrorText error={settings.error} />;

  if (!shown) {
    return (
      <p className="text-xs text-muted-foreground">
        {t('Add translation languages under Settings › General to translate tours.')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {languages.map((language) => (
          <Button
            key={language}
            variant={language === shown ? 'secondary' : 'ghost'}
            onClick={() => setPicked(language)}
          >
            {languageName(language)}
          </Button>
        ))}
      </div>
      <LanguageForm key={shown} tour={tour} language={shown} />
    </div>
  );
};
