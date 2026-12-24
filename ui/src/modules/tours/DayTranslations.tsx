import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { lines, text } from '~/lib/form.ts';
import { notifySuccess, useAfterChange, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Unfinished } from './ItineraryNotes.tsx';
import { complete } from './itinerarySaving.ts';
import { otherLanguage } from './languages.ts';
import { type Day, dayFields, translatable, translatedCount } from './TranslationFields.tsx';
import { Editable, Rows, type RowsForm, Titled } from './TranslationSection.tsx';

type Version = Outputs['itineraries']['get'];

interface DaysProps {
  tour: Tour;
  editable: boolean;
  form?: RowsForm;
  /** Say which days are still to be written. */
  showMissing?: boolean;
  onSaved?: () => void;
}

const dayWordsOf = (form: FormData, day: Day) => {
  const field = (name: string) => `${name}-${day.id}`;

  return {
    id: day.id,
    words: {
      title: text(form, field('title')),
      description: text(form, field('description')),
      location: text(form, field('location')),
      activities: lines(form, field('activities')),
      meals: lines(form, field('meals')),
      accommodation: text(form, field('accommodation')),
      transport: text(form, field('transport')),
      meetingPoint: text(form, field('meetingPoint')),
      preparation: text(form, field('preparation')),
      safety: text(form, field('safety')),
      optionalActivities: text(form, field('optionalActivities')),
    },
  };
};

/** The days of the itinerary version being edited, or of the published one to read. */
const DayWords = ({
  tour,
  version,
  editable,
  form: rowsForm,
  showMissing,
  onSaved,
}: DaysProps & { version: Version }) => {
  const { t } = useTranslation('tms');
  const language = otherLanguage(tour.contentLanguage);
  const draft = version.status === 'draft';
  const { can } = useAccess();
  const after = useAfterChange([orpc.itineraries.key()]);
  const finish = useMutation(orpc.itineraries.publish.mutationOptions(after));

  const start = useMutation(
    orpc.itineraries.createDraft.mutationOptions(useChangeEffects([orpc.itineraries.key()])),
  );

  // As the itinerary's own save does: once every day is written, the save finishes it.
  const save = useMutation(
    orpc.itineraries.saveTranslations.mutationOptions(
      useChangeEffects([orpc.itineraries.key()], () => {
        onSaved?.();

        if (complete(version, tour) && can('tms.tour.publish')) finish.mutate({ id: version.id });
        else notifySuccess();
      }),
    ),
  );

  const perDay = version.days.map((day) => ({
    day,
    fields: translatable(dayFields(t, day, day.translations[language])),
  }));

  return (
    <Section
      title={<Titled title={t('Itinerary')} fields={perDay.flatMap((each) => each.fields)} />}
      actions={
        editable &&
        !draft && (
          <Button
            variant="outline"
            size="sm"
            disabled={start.isPending}
            onClick={() => start.mutate({ tourId: tour.id })}
          >
            {t('Translate days')}
          </Button>
        )
      }
    >
      {draft && <Unfinished version={version} tour={tour} showMissing={showMissing} />}
      <ErrorText error={start.error ?? finish.error} />
      <Editable
        key={version.daysToken}
        editable={editable && draft}
        form={rowsForm}
        save={(form) =>
          save.mutate({
            id: version.id,
            language,
            daysToken: version.daysToken,
            days: version.days.map((day) => dayWordsOf(form, day)),
          })
        }
        error={save.error}
        pending={save.isPending || finish.isPending}
      >
        {perDay.map(
          ({ day, fields }) =>
            fields.length > 0 && (
              <div key={day.id} className="flex flex-col gap-3">
                <h3 className="pt-2 text-sm font-semibold">
                  {t('Day {{n}}', { n: day.dayNumber })} · {day.title}
                </h3>
                <Rows fields={fields} language={language} disabled={!editable || !draft} />
              </div>
            ),
        )}
      </Editable>
    </Section>
  );
};

/** The itinerary being translated: the draft if there is one, else the latest version. */
const useVersion = (tour: Tour) => {
  const versions = useQuery(orpc.itineraries.list.queryOptions({ input: { tourId: tour.id } }));
  const rows = versions.data ?? [];
  const id = (rows.find((row) => row.status === 'draft') ?? rows[0])?.id;

  const version = useQuery({
    ...orpc.itineraries.get.queryOptions({ input: { id: id ?? '' } }),
    enabled: id !== undefined,
  });

  return {
    version: version.data,
    none: versions.data?.length === 0,
    error: versions.error ?? version.error,
  };
};

/** How many of the days' fields still lack a translation; null before any has one. */
export const useMissingDays = (tour: Tour) => {
  const { t } = useTranslation('tms');
  const language = otherLanguage(tour.contentLanguage);

  const fields = (useVersion(tour).version?.days ?? []).flatMap((day) =>
    translatable(dayFields(t, day, day.translations[language])),
  );

  const done = translatedCount(fields);

  return done ? fields.length - done : null;
};

/** The itinerary's days in the tour's other language, beside the words they translate. */
export const Days = ({ tour, ...props }: DaysProps) => {
  const { t } = useTranslation('tms');
  const { version, none, error } = useVersion(tour);

  if (none) return <p className="text-sm text-muted-foreground">{t('No itinerary yet')}</p>;

  if (!version) return <ErrorText error={error} />;

  return <DayWords tour={tour} version={version} {...props} />;
};
