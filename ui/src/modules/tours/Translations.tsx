import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { translationOf } from './builder/WordFields.tsx';
import { Days } from './DayTranslations.tsx';
import { type Language, LANGUAGE_NAMES, otherLanguage } from './languages.ts';
import { tourFields, translatable } from './TranslationFields.tsx';
import { Editable, Rows, Titled } from './TranslationSection.tsx';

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
        <Rows fields={fields} language={language} disabled={!editable} />
      </Editable>
    </Section>
  );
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
