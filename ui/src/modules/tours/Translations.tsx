import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CardForm } from '~/components/SaveForm.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { ShareBar } from '~/components/ShareBar.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { lines, text } from '~/lib/form.ts';
import { notifySuccess, useAfterChange, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { translationOf } from './builder/WordFields.tsx';
import { Unfinished } from './ItineraryNotes.tsx';
import { complete } from './itinerarySaving.ts';
import { type Language, LANGUAGE_NAMES, otherLanguage } from './languages.ts';
import {
  type Day,
  dayFields,
  type Field,
  FieldRow,
  tourFields,
  translatable,
  translatedCount,
} from './TranslationFields.tsx';

type Version = Outputs['itineraries']['get'];

/** How much is done, as a count and a bar. */
const Progress = ({ fields }: { fields: Field[] }) => {
  const { t } = useTranslation('tms');
  const done = translatedCount(fields);

  return (
    <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
      <ShareBar
        className="h-1.5 w-20"
        total={fields.length}
        parts={[{ key: 'done', value: done, fill: 'bg-success' }]}
      />
      {t('{{done}} of {{total}} translated', { done, total: fields.length })}
    </span>
  );
};

/** The column titles: the tour's own language, then the one being written. */
const Columns = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const named = (language: Language) => ({ language: t(LANGUAGE_NAMES[language]) });

  return (
    <div className="hidden grid-cols-2 gap-x-4 border-b pb-1 text-xs font-semibold sm:grid">
      <span>{t('Original · {{language}}', named(tour.contentLanguage))}</span>
      <span>{t('Translation · {{language}}', named(otherLanguage(tour.contentLanguage)))}</span>
    </div>
  );
};

const Rows = ({ fields, disabled }: { fields: Field[]; disabled: boolean }) =>
  fields.map((field) => <FieldRow key={field.name} field={field} disabled={disabled} />);

/** A form when the member may write here, else the same rows to read. */
const Editable = ({
  editable,
  save,
  error,
  pending,
  children,
}: {
  editable: boolean;
  save: (form: FormData) => void;
  error: Error | null;
  pending: boolean;
  children: ReactNode;
}) =>
  editable ? (
    <CardForm save={save} error={error} pending={pending}>
      {children}
    </CardForm>
  ) : (
    <div className="flex flex-col gap-3">{children}</div>
  );

const Titled = ({ title, fields }: { title: string; fields: Field[] }) => (
  <span className="flex flex-wrap items-center gap-3">
    {title}
    <Progress fields={fields} />
  </span>
);

/** The tour's own words: name, descriptions, lists and search text. */
const TourWords = ({ tour, editable }: { tour: Tour; editable: boolean }) => {
  const { t } = useTranslation('tms');
  const language = otherLanguage(tour.contentLanguage);

  const query = useQuery(
    orpc.tourContent.listTranslations.queryOptions({ input: { tourId: tour.id } }),
  );

  const after = useAfterChange([orpc.tourContent.key(), orpc.tours.key()]);
  const save = useMutation(orpc.tourContent.saveTranslation.mutationOptions(after));
  const remove = useMutation(orpc.tourContent.removeTranslation.mutationOptions(after));

  if (!query.data) return <ErrorText error={query.error} />;

  const row = query.data.find((each) => each.language === language);
  const fields = translatable(tourFields(t, tour, row));

  return (
    <Section
      title={<Titled title={t('Tour')} fields={fields} />}
      actions={
        editable &&
        row && (
          <Button
            variant="ghost"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ tourId: tour.id, language })}
          >
            {t('Remove translation')}
          </Button>
        )
      }
    >
      <Editable
        key={query.dataUpdatedAt}
        editable={editable}
        save={(form) => save.mutate({ tourId: tour.id, language, ...translationOf(form, 'all') })}
        error={save.error ?? remove.error}
        pending={save.isPending}
      >
        <Rows fields={fields} disabled={!editable} />
      </Editable>
    </Section>
  );
};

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
}: {
  tour: Tour;
  version: Version;
  editable: boolean;
}) => {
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
      {draft && <Unfinished version={version} tour={tour} />}
      <ErrorText error={start.error ?? finish.error} />
      <Editable
        key={version.daysToken}
        editable={editable && draft}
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
                <Rows fields={fields} disabled={!editable || !draft} />
              </div>
            ),
        )}
      </Editable>
    </Section>
  );
};

/** The draft if there is one, else the latest version. */
const Days = ({ tour, editable }: { tour: Tour; editable: boolean }) => {
  const versions = useQuery(orpc.itineraries.list.queryOptions({ input: { tourId: tour.id } }));
  const rows = versions.data ?? [];
  const id = (rows.find((row) => row.status === 'draft') ?? rows[0])?.id;

  const version = useQuery({
    ...orpc.itineraries.get.queryOptions({ input: { id: id ?? '' } }),
    enabled: id !== undefined,
  });

  if (!version.data) return <ErrorText error={versions.error ?? version.error} />;

  return <DayWords tour={tour} version={version.data} editable={editable} />;
};

/** The tour's words and its itinerary's in the tour's other language, side by side with its own. */
export const Translations = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const editable = can('tms.tour.manage') && !readOnly;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-xs text-muted-foreground">
        {t('An empty field shows the original text on the website.')}
      </p>
      <Columns tour={tour} />
      <TourWords tour={tour} editable={editable} />
      <Days tour={tour} editable={editable} />
    </div>
  );
};
